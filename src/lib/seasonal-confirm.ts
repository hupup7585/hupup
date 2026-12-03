import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * The seasonal offers sign-up confirmation text (Abraham, Nov 27, 2026: approved word for word, switched on).
 * Sent once, right away, when a number joins the seasonal offers: phone Line 8 press 1, a JOIN text reply, or the
 * website sign-up box (confirmed with YES). It goes out on Shabbes too (the customer asked for it). A number that was
 * already signed up, or that already got this text, never gets a second one. The Owner can edit the wording in Admin,
 * Hotline prompts, Texts and emails ("msg_seasonal_join_confirm").
 */
export const SEASONAL_JOIN_CONFIRM_TEXT =
  "Hup Up Attractions: You have joined our seasonal offers. You will never miss a deal, special, or new rentals, with up to 5 messages a year. Message and data rates may apply. Reply STOP to stop, or HELP for help.";
export const SEASONAL_JOIN_CONFIRM_EVENT = "seasonal_join_confirm";

/** Abraham, Nov 30, 2026, 12:31 AM ET: the confirmation goes out only the FIRST time a number ever signs up; kept
 *  for good per number (a setting row per number, never cleared; the sent texts are a second check). */
const sentKey = (phone: string) => `sent:seasonal-confirm:${phone}`;

/** Did this number already get the sign-up confirmation (one that was not blocked or failed)? */
export async function gotSeasonalJoinConfirm(phone: string): Promise<boolean> {
  const marked = await db.execute(sql`SELECT 1 FROM app_settings WHERE key = ${sentKey(phone)} LIMIT 1`);
  if (marked.rows.length) return true;
  // Deep check Nov 30 03:00 Z7: the website's own sign-up confirmation (decision 17) counts too: one confirmation per
  // number for good, whichever way it signed up first
  const { WEBSITE_PROMO_SIGNED_UP_SMS } = await import("@/lib/sms-consent-copy");
  const [m] = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.toNumber, phone),
        eq(schema.messages.direction, "out"),
        sql`(${schema.messages.event} = ${SEASONAL_JOIN_CONFIRM_EVENT} OR (${schema.messages.event} = 'consent_confirmation' AND ${schema.messages.body} = ${WEBSITE_PROMO_SIGNED_UP_SMS}))`,
        sql`${schema.messages.status} not in ('blocked', 'failed', 'undelivered', 'canceled')`,
      ),
    )
    .limit(1);
  return Boolean(m);
}

/** Deep check Nov 30 03:00 Z7: marks the number as having had its one sign-up confirmation (website path). */
export async function markSeasonalConfirmSent(phone: string): Promise<void> {
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${sentKey(phone)}, to_jsonb(${new Date().toISOString()}::text), now()) ON CONFLICT (key) DO NOTHING`);
}

/** The Owner setting (Admin > All settings, Texts and promotions); on unless turned off. */
export async function seasonalJoinConfirmOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = (await getSettings()).seasonalJoinConfirmOn as unknown;
  return v !== false && v !== "false";
}

/**
 * WB-45 (deep check website, Dec 2, 2026): does a website sign-up get the confirmation? asBuilt (today): always, the
 * switch covers JOIN / START texts and the phone line only. all: the switch covers the website too.
 */
export async function websiteJoinConfirmOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const scope = String(((await getSettings()) as Record<string, unknown>).seasonalJoinConfirmScope ?? "asBuilt");
  return scope !== "all" || (await seasonalJoinConfirmOn());
}

/** The text as it goes out: the Owner's edited wording from Admin, or the approved wording. */
export async function seasonalJoinConfirmText(): Promise<string> {
  const { messageText } = await import("@/lib/ivr/prompts");
  return (await messageText("msg_seasonal_join_confirm")).trim() || SEASONAL_JOIN_CONFIRM_TEXT;
}

/**
 * Deep check Nov 30 11:58 B24: runs `fn` holding the same per-number claim as sendSeasonalJoinConfirm, so the website's
 * sign-up confirmation and a JOIN / START at the same moment (or two website posts) send one text. Returns null when
 * another sign-up holds the claim (it sends the one text).
 */
export async function withSeasonalConfirmClaim<T>(phone: string, fn: () => Promise<T>): Promise<T | null> {
  const k = `lock:seasonal-confirm:${phone}`;
  const got = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${k}, '"locked"'::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - interval '60 seconds' RETURNING key`);
  if (!got.rows.length) return null;
  try {
    return await fn();
  } finally {
    await db.execute(sql`DELETE FROM app_settings WHERE key = ${k}`).catch(() => undefined);
  }
}

/**
 * Sends the confirmation once. `alreadySignedUp` = the number was signed up before this join (no text then).
 * Returns whether a text was sent.
 */
export async function sendSeasonalJoinConfirm(phone: string, o: { customerId?: number | null; callSid?: string | null; alreadySignedUp?: boolean } = {}): Promise<boolean> {
  if (o.alreadySignedUp) return false;
  // Admin plan Phase 2 (Nov 28, 2026): the Owner can turn the text off (All settings); on by default, as approved
  if (!(await seasonalJoinConfirmOn())) return false;
  // Deep check Nov 29 S34: two joins at the same moment (a JOIN text and Line 8 press 1) both passed the "already got
  // it" check and both sent it. One claim per number (a short marker row, taken over after a minute if a run crashed)
  const k = `lock:seasonal-confirm:${phone}`;
  const got = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${k}, '"locked"'::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - interval '60 seconds' RETURNING key`);
  if (!got.rows.length) return false;
  try {
    // Decided item O5: the first time ever only (today); "every_join" (off by default) sends it on each new join
    const { getSettings } = await import("@/lib/settings");
    const every = ((await getSettings()) as unknown as Record<string, unknown>).joinConfirmWhen === "every_join";
    if (!every && (await gotSeasonalJoinConfirm(phone))) return false;
    const { sendMessage } = await import("@/lib/sms");
    const r = await sendMessage({ to: phone, body: await seasonalJoinConfirmText(), kind: "system", event: SEASONAL_JOIN_CONFIRM_EVENT, customerId: o.customerId ?? null, callSid: o.callSid ?? null });
    if (r.sent) await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${sentKey(phone)}, to_jsonb(${new Date().toISOString()}::text), now()) ON CONFLICT (key) DO NOTHING`);
    return r.sent;
  } finally {
    await db.execute(sql`DELETE FROM app_settings WHERE key = ${k}`).catch(() => undefined);
  }
}
