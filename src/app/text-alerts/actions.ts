"use server";

import { headers } from "next/headers";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import { sendMessage } from "@/lib/sms";
import { ConsentBlockedError, TRANSACTIONAL_CONFIRMATION_SMS, consentState, recordConsent } from "@/lib/sms-consent";
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";
import { smsSignupNotActive, webConsentCopy } from "@/lib/sms-terms-v2";

export type SignUpState = { ok?: boolean; error?: string; stopped?: boolean; promo?: boolean; orders?: boolean; alreadyPromo?: boolean; textSent?: boolean };

const MAX_PER_PHONE_PER_DAY = 6; // 3 sign-ups x 2 boxes
const MAX_PER_IP_PER_DAY = 20;
const WEB_PROMO_REQUEST = "sms.web_promo_request";

/** Preview builds share the production database: never create real consent records from the preview site. */
export async function signUpsDisabledReason(): Promise<string | null> {
  if (process.env.VERCEL_ENV === "preview" && process.env.ALLOW_PREVIEW_DB_WRITES !== "1") {
    return "This is the preview site, so sign-ups are turned off here and no consent is recorded.";
  }
  return null;
}

export async function signUpForTexts(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  if (String(form.get("company") || "")) return { ok: true }; // honeypot: bots fill hidden fields
  // Extra check E2 (Nov 27, 2026): US and Canadian numbers only (+1 and 10 digits), as the message says; a "+44..."
  // or other international number is refused, so nobody can make the site text numbers abroad
  const phone = toE164(String(form.get("phone") || ""));
  // Deep check Nov 30 03:00 Z31: a real North American number (area code and exchange never start with 0 or 1)
  if (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return { error: "Please enter a valid 10-digit US or Canadian mobile number." };
  const orders = form.get("transactional") === "on";
  const promo = form.get("marketing") === "on";
  if (!orders && !promo) return { error: "Please check at least one box to sign up." };
  // SMS v3: the time zone is optional (without it, promos go out only when both the area-code zone and Eastern Time allow)

  const disabled = await signUpsDisabledReason();
  if (disabled) return { error: disabled };
  // Extra check E10 (Nov 27, 2026): while the button shows "Not active yet", a direct post records nothing either
  const notActive = smsSignupNotActive();
  if (notActive) return { error: notActive };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const userAgent = h.get("user-agent")?.slice(0, 500) ?? null;
  // Deep check Nov 30 03:00 Z14: the homepage "Stay Informed" form posts here too; its consent record names the homepage
  const pageUrl = `${config.siteUrl()}${form.get("source") === "/" ? "/" : "/text-alerts"}`; // the page the customer saw

  // Deep check 14:58 V31 (Nov 29, 2026): the limits are counted and this sign-up is written down as "pending" under a
  // lock on the number and the internet address, so many sign-ups at the same moment can't all pass the count before
  // any of them is saved (as the catalog boxes, V1). A pending sign-up counts its boxes until it is finished.
  const boxes = (orders ? 1 : 0) + (promo ? 1 : 0);
  const claimId = await claimSignUp(phone, ip, userAgent, boxes);
  if (claimId === null) return { error: "Too many sign-ups right now. Please try again tomorrow or call us." };
  try {
    return await finishSignUp(form, { phone, ip, userAgent, pageUrl, orders, promo });
  } finally {
    await db.update(schema.auditLog).set({ after: { pending: false, boxes } }).where(eq(schema.auditLog.id, claimId));
  }
}

const SIGNUP_CLAIM = "sms.web_signup_claim";

/** The limits, counted under the locks; returns the pending row's id, or null when a limit is reached. */
async function claimSignUp(phone: string, ip: string | null, userAgent: string | null, boxes: number): Promise<number | null> {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"text-alerts-phone:" + phone}))`);
    if (ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"text-alerts-ip:" + ip}))`);
    const count = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.smsConsents)
            .where(and(eq(schema.smsConsents.source, "web"), gt(schema.smsConsents.createdAt, since), cond))
        )[0]?.n ?? 0,
      );
    // Extra check E1 (Nov 27, 2026): a promo-box request (SMS v3 writes no consent row until YES) counts toward the same
    // limits, from its own log row, so the promo box alone can't be used to text many numbers
    const promoCount = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.auditLog)
            .where(and(eq(schema.auditLog.action, WEB_PROMO_REQUEST), gt(schema.auditLog.createdAt, since), cond))
        )[0]?.n ?? 0,
      );
    // sign-ups still being handled (their rows are not written yet): each counts its boxes
    const pending = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`coalesce(sum((${schema.auditLog.after}->>'boxes')::int), 0)` })
            .from(schema.auditLog)
            .where(and(eq(schema.auditLog.action, SIGNUP_CLAIM), gt(schema.auditLog.createdAt, since), sql`${schema.auditLog.after}->>'pending' = 'true'`, cond))
        )[0]?.n ?? 0,
      );
    const byPhone = (await count(eq(schema.smsConsents.phone, phone))) + (await promoCount(eq(schema.auditLog.entityId, phone))) + (await pending(eq(schema.auditLog.entityId, phone)));
    const byIp = ip ? (await count(eq(schema.smsConsents.ip, ip))) + (await promoCount(eq(schema.auditLog.ip, ip))) + (await pending(eq(schema.auditLog.ip, ip))) : 0;
    if (byPhone >= MAX_PER_PHONE_PER_DAY || byIp >= MAX_PER_IP_PER_DAY) return null;
    const [row] = await tx.insert(schema.auditLog).values({ action: SIGNUP_CLAIM, entityType: "phone", entityId: phone, ip, userAgent, after: { pending: true, boxes } }).returning({ id: schema.auditLog.id });
    return row.id;
  });
}

async function finishSignUp(form: FormData, x: { phone: string; ip: string | null; userAgent: string | null; pageUrl: string; orders: boolean; promo: boolean }): Promise<SignUpState> {
  const { phone, ip, userAgent, pageUrl, orders, promo } = x;
  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (customer?.smsOptOut) return { stopped: true };
  // Decision D18: a number already signed up for promotional texts is told so (Abraham's words) and gets no text for the
  // promotions box: no YES request, no second confirmation. The order texts box, if also checked, goes on as usual.
  const alreadyPromo = promo && Boolean(customer?.marketingOptIn);
  if (alreadyPromo && !orders) return { ok: true, alreadyPromo: true };
  const promoNew = promo && !alreadyPromo;

  const copy = webConsentCopy();
  const base = { phone, source: "web" as const, method: "checkbox" as const, wordingVersion: copy.version, response: "checked", ip, userAgent, pageUrl };
  let customerId = customer?.id;
  // Deep check Nov 30 06:00 A11: a number already signed up for order texts (its latest order-texts record is a sign-up)
  // does not get the order-texts confirmation again, so the form can't be used to text anyone's number over and over.
  // A number that stopped and signs up again still gets it. (Whether it is only ever the first time: decision 68.)
  const ordersAlreadyOn = orders && (await consentState(phone)).transactional?.action === "opt_in";
  // Deep check Nov 29 08:58 D14: after STOP then JOIN (promotions back on, order texts still stopped) the order box is
  // refused by the consent rule (only START then YES lifts a STOP): the page says so instead of an error page
  if (orders) {
    try {
      customerId = await recordConsent({ ...base, scope: "transactional", action: "opt_in", wording: copy.transactional });
    } catch (e) {
      if (e instanceof ConsentBlockedError) return { stopped: true };
      throw e;
    }
  }
  // Decision 17 (Abraham, Nov 29, 2026, 10:53 PM ET): a WEBSITE promotions sign-up is enrolled right away, with no YES
  // reply, and gets one confirmation text in his exact words. The phone key, staff sign-ups and START keep the YES step.
  if (promoNew) {
    try {
      customerId = await recordConsent({ ...base, scope: "marketing", action: "opt_in", wording: copy.marketing });
    } catch (e) {
      if (e instanceof ConsentBlockedError) return { stopped: true };
      throw e;
    }
  }


  const firstName = String(form.get("firstName") || "").trim().slice(0, 60);
  if (firstName && customerId && !customer?.name) await db.update(schema.customers).set({ name: firstName }).where(eq(schema.customers.id, customerId));

  // One confirmation text per program joined (non-promotional).
  // B8 (deep check Nov 30 11:58): "A confirmation text is on its way" shows only when a text really went out or is
  // waiting to go out (held for quiet hours or Shabbos), never after a refused or failed send
  let textSent = false;
  const went = (r: { sent: boolean; held?: boolean }) => void (textSent ||= r.sent || Boolean(r.held));
  if (orders && !ordersAlreadyOn) went(await sendMessage({ to: phone, body: TRANSACTIONAL_CONFIRMATION_SMS, kind: "system", event: "consent_confirmation", customerId }));
  // Abraham, Nov 30, 2026, 12:31 AM ET (deep check 03:00 Z7): the sign-up confirmation goes out only the first time a
  // number ever signs up (website, JOIN or START), kept per number for good
  if (promoNew) {
    const { gotSeasonalJoinConfirm, markSeasonalConfirmSent, withSeasonalConfirmClaim } = await import("@/lib/seasonal-confirm");
    // deep check Nov 30 11:58 B24: under the per-number claim JOIN uses, so two sign-ups at once send one text
    await withSeasonalConfirmClaim(phone, async () => {
      if (await gotSeasonalJoinConfirm(phone)) return;
      const r = await sendMessage({ to: phone, body: WEBSITE_PROMO_SIGNED_UP_SMS, kind: "system", event: "consent_confirmation", customerId });
      if (r.sent) await markSeasonalConfirmSent(phone);
      went(r);
    });
  }
  return { ok: true, orders, promo: promoNew, alreadyPromo, textSent }; // A11, B8: the page leaves out "a confirmation text is on its way" when no text went out
}
