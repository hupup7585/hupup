import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";
import { hasTransactionalConsent, inMarketingHours, sendMessage } from "@/lib/sms";

/**
 * JOIN invitation (Abraham, Nov 10, 2026): one separate text per customer, never inside an order text, inviting
 * them to reply JOIN. A JOIN reply only requests the approved confirmation text; YES within 24 hours signs up.
 *
 * Built and SWITCHED OFF. Abraham chooses the exact wording before it is turned on. The yearly number always comes
 * from PROMOS_PER_YEAR, the same number the phone line and the confirmation text use.
 */
export const JOIN_INVITE_ON = false;

/** Draft only (Abraham's earlier line); he picks the final wording before JOIN_INVITE_ON is set to true. */
export const JOIN_INVITE_DRAFT = "Hup Up Attractions: Want seasonal offers and updates? Reply JOIN for up to {n} promo texts a year.";
export const JOIN_INVITE_EVENT = "join_invite";

export function joinInviteText(template = JOIN_INVITE_DRAFT): string {
  return template.replace("{n}", String(PROMOS_PER_YEAR));
}

/** Q60 (Abraham, Dec 1, 2026, 10:32 PM ET): the approved invite wording, as the Owner last saved it in Admin > Campaigns. */
export const JOIN_INVITE_APPROVED = "Hup Up Attractions: You will receive text notifications and updates about your order. To also receive our special offers and new rentals, reply JOIN.";
export const JOIN_INVITE_MAX = 320;
/** New plan item 36 (Dec 2, 2026): the Owner's switch on Campaigns (off to start, as today). */
export async function joinInviteOnNow(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  if (s.joinInviteOn === true) return true;
  // Deep check addendum: the catalog JOIN choice "…_and_order" also sends the invitation after an order
  const { catalogInviteMode, withOrderInvite } = await import("@/lib/catalog-join-invite");
  return withOrderInvite(catalogInviteMode((s as unknown as Record<string, unknown>).catalogJoinInvite));
}

export async function joinInviteTemplate(): Promise<string> {
  const { getSettings } = await import("@/lib/settings");
  const t = String((await getSettings()).joinInviteText ?? "").trim();
  return t || JOIN_INVITE_APPROVED;
}

type Candidate = { id: number; phone: string; smsOptOut: boolean; marketingOptIn: boolean; isTest: boolean; timeZone: string | null };

/** Who may get the invitation: order-text consent, a confirmed or finished order, no promo decision ever (joined, declined, NOPROMO), no STOP, not a test entry, never invited. */
export async function joinInviteEligible(c: Candidate): Promise<boolean> {
  if (c.smsOptOut || c.marketingOptIn || c.isTest) return false;
  if (!(await hasTransactionalConsent(c.phone))) return false;
  const [invited] = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .where(and(eq(schema.messages.contactPhone, c.phone), eq(schema.messages.event, JOIN_INVITE_EVENT)))
    .limit(1);
  if (invited) return false;
  // Never to anyone who joined, asked to join, declined, or sent NOPROMO or STOP: any promo decision on record ends it.
  const [promoDecision] = await db
    .select({ id: schema.smsConsents.id })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.phone, c.phone), eq(schema.smsConsents.scope, "marketing")))
    .limit(1);
  if (promoDecision) return false;
  const [askedBefore] = await db
    .select({ id: schema.smsReenrollRequests.id })
    .from(schema.smsReenrollRequests)
    .where(and(eq(schema.smsReenrollRequests.phone, c.phone), eq(schema.smsReenrollRequests.scope, "marketing")))
    .limit(1);
  return !askedBefore;
}

const lockKey = (phone: string) => `lock:join-invite:${phone}`;

/** P30: claim one customer's invitation (a lock row; one older than 2 minutes is from a run that stopped, and is taken over). */
async function claim(phone: string): Promise<boolean> {
  const got = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${lockKey(phone)}, '"locked"'::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - interval '2 minutes' RETURNING key`);
  return got.rows.length > 0;
}

/**
 * Daily job: send the invitation to eligible customers, once each, only during promo hours. Does nothing while
 * JOIN_INVITE_ON is false.
 */
export async function sendJoinInvites(now = new Date(), onIn?: boolean, templateIn?: string): Promise<{ on: boolean; sent: number; skipped: number }> {
  const on = onIn ?? (JOIN_INVITE_ON || (await joinInviteOnNow())); // new plan item 36: the Owner's switch on Campaigns
  if (!on) return { on: false, sent: 0, skipped: 0 };
  const template = templateIn ?? (await joinInviteTemplate()); // Q60: the wording saved in Admin
  const rows = await db
    .selectDistinct({
      id: schema.customers.id,
      phone: schema.customers.phone,
      smsOptOut: schema.customers.smsOptOut,
      marketingOptIn: schema.customers.marketingOptIn,
      isTest: schema.customers.isTest,
      timeZone: schema.customers.timeZone,
    })
    .from(schema.customers)
    .innerJoin(schema.orders, eq(schema.orders.customerId, schema.customers.id))
    .where(and(isNotNull(schema.customers.phone), inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "PICKED_UP"])));
  let sent = 0;
  let skipped = 0;
  for (const r of rows) {
    const c = { ...r, phone: r.phone as string };
    if (!(await joinInviteEligible(c)) || !inMarketingHours(c.phone, now, c.timeZone)) {
      skipped++;
      continue;
    }
    // Deep check 09:00 P30: two runs at the same moment (the daily Vercel job and the Cloudflare scheduler) could both
    // find a customer not invited yet and both text them. The customer is claimed first (one short lock row per number,
    // taken in one statement), checked again inside the claim, and only then texted; the other run finds it taken or
    // the invitation already sent.
    const claimed = await claim(c.phone);
    if (!claimed) {
      skipped++;
      continue;
    }
    try {
      if (!(await joinInviteEligible(c))) {
        skipped++;
        continue;
      }
      const res = await sendMessage({ to: c.phone, body: joinInviteText(template), kind: "system", event: JOIN_INVITE_EVENT, customerId: c.id, now });
      if (res.sent) sent++;
      else skipped++;
    } finally {
      await db.execute(sql`DELETE FROM app_settings WHERE key = ${lockKey(c.phone)}`);
    }
  }
  return { on: true, sent, skipped };
}
