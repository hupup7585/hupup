import { and, eq, or } from "drizzle-orm";
import { schema } from "@/lib/db";
import { orderTextsStopped, recordConsentDetailed, type Exec } from "@/lib/sms-consent";
import { REENROLL_WINDOW_HOURS, START_CONFIRMATION_SMS, START_CONFIRMATION_VERSION } from "@/lib/sms-consent-copy";
import { promoConfirmRequestSms, PROMO_CONFIRM_VERSION, PROMO_CONFIRM_WINDOW_HOURS } from "@/lib/sms-terms-v2";

/**
 * Since decision U26 (Abraham, Nov 30, 2026, 12:30 AM ET) a texted START signs the number up at once: startKeyword
 * below, used by sms-inbound.ts. handleStart (no longer called) and the YES step below are the older START -> YES path;
 * the YES step still answers the promotional YES (requestPromoByCustomer) and START requests opened before U26.
 *
 * START -> YES re-enrollment (order/service texts only). Every function runs inside the caller's transaction,
 * which has already locked the customer row, so a STOP and a YES for the same number can't interleave.
 *
 *  START  (number opted out)  -> one pending confirmation for 24 hours + the START confirmation text.
 *  YES    (active pending)    -> new order/service consent; block lifted; request confirmed.
 *  STOP   (pending)           -> request canceled; a late YES does nothing.
 *  YES with no active pending, or START from a number that isn't opted out -> nothing.
 */

type Customer = typeof schema.customers.$inferSelect;

/** Deep check Nov 29 03:00 T30: times in consent records in New York time, like JOIN's ("Nov 29, 2026, 1:05 AM ET"). */
const easternStamp = (d: Date) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET`;

async function activePending(tx: Exec, phone: string, now: Date, scope: "transactional" | "marketing" = "transactional") {
  const rows = await tx
    .select()
    .from(schema.smsReenrollRequests)
    .where(and(eq(schema.smsReenrollRequests.phone, phone), eq(schema.smsReenrollRequests.status, "pending"), eq(schema.smsReenrollRequests.scope, scope)));
  let active: (typeof rows)[number] | null = null;
  for (const r of rows) {
    if (r.expiresAt.getTime() > now.getTime()) active = r;
    else await tx.update(schema.smsReenrollRequests).set({ status: "expired", resolvedAt: now, resolution: "expired" }).where(eq(schema.smsReenrollRequests.id, r.id));
  }
  return active;
}

/** Returns whether a new confirmation text should be sent (false for ineligible numbers and repeated STARTs). */
export async function handleStart(tx: Exec, customer: Customer | null, phone: string, text: string, now = new Date()): Promise<{ sendConfirmation: boolean; reason: string }> {
  // Deep check Nov 29 03:00 T4: after STOP then JOIN the block is lifted for promotions only; order texts are still
  // stopped, so START still asks YES for them
  if (!customer?.smsOptOut && !(customer && (await orderTextsStopped(tx, phone)))) return { sendConfirmation: false, reason: "not_opted_out" };
  if (await activePending(tx, phone, now)) return { sendConfirmation: false, reason: "already_pending" };
  // Deep check Nov 29 08:58 D6: one question at a time (one pending request per number, index sms_reenroll_one_pending):
  // a promotions YES question still waiting gives way to the order-texts one; after that YES, promotions are asked again
  await tx
    .update(schema.smsReenrollRequests)
    .set({ status: "canceled", resolvedAt: now, resolution: "start_order_texts_first" })
    .where(and(eq(schema.smsReenrollRequests.phone, phone), eq(schema.smsReenrollRequests.status, "pending"), eq(schema.smsReenrollRequests.scope, "marketing")));
  await tx.insert(schema.smsReenrollRequests).values({
    phone,
    customerId: customer.id,
    scope: "transactional",
    status: "pending",
    promptText: START_CONFIRMATION_SMS,
    startMessage: text,
    requestedAt: now,
    expiresAt: new Date(now.getTime() + REENROLL_WINDOW_HOURS * 3600 * 1000),
  });
  return { sendConfirmation: true, reason: "pending_created" };
}

/** YES: restores order/service consent only if an active START confirmation exists. */
export async function handleYes(
  tx: Exec,
  customer: Customer | null,
  phone: string,
  text: string,
  now = new Date(),
): Promise<{ confirmed: boolean; reason: string; scope?: "transactional" | "marketing" }> {
  // T4: a START confirmation waiting after STOP then JOIN (order texts still stopped) is answered first
  const afterJoin = Boolean(customer && !customer.smsOptOut && (await orderTextsStopped(tx, phone)) && (await activePending(tx, phone, now)));
  if (customer && !customer.smsOptOut && !afterJoin) return handlePromoYes(tx, customer, phone, text, now);
  if (!customer?.smsOptOut && !afterJoin) return { confirmed: false, reason: "not_opted_out" };
  if (!customer) return { confirmed: false, reason: "not_opted_out" };
  const pending = await activePending(tx, phone, now);
  if (!pending) return { confirmed: false, reason: "no_active_confirmation" };
  // Lift the block first (same transaction) so the new consent can be recorded; promotions stay off.
  // every record with this number (deep check item 14: STOP is checked for the number, so its lifting is too)
  await tx.update(schema.customers).set({ smsOptOut: false }).where(customer.phone ? or(eq(schema.customers.id, customer.id), eq(schema.customers.phone, customer.phone)) : eq(schema.customers.id, customer.id));
  const { consentId } = await recordConsentDetailed(
    {
      phone,
      scope: "transactional",
      action: "opt_in",
      source: "keyword",
      method: "keyword",
      wording: pending.promptText,
      wordingVersion: START_CONFIRMATION_VERSION,
      response: `texted "${text.trim()}" to the START confirmation sent ${easternStamp(pending.requestedAt)}`,
      viaStartConfirmation: true,
    },
    tx,
  );
  await tx
    .update(schema.smsReenrollRequests)
    .set({ status: "confirmed", resolvedAt: now, resolution: `consent ${consentId}`, confirmConsentId: consentId })
    .where(eq(schema.smsReenrollRequests.id, pending.id));
  return { confirmed: true, reason: "confirmed", scope: "transactional" };
}

/**
 * SMS Terms v2: written promotional consent. A phone keypress or a staff-recorded yes only creates this pending
 * request and texts PROMO_CONFIRM_REQUEST_SMS; the number is enrolled only when it replies YES within the window.
 * Returns whether the confirmation text should be sent (not for opted-out numbers, people already enrolled, or a
 * request that is still waiting).
 */
export async function requestPromoConfirmation(
  tx: Exec,
  customer: Customer | null,
  phone: string,
  how: string,
  now = new Date(),
): Promise<{ sendConfirmation: boolean; reason: string }> {
  if (customer?.smsOptOut) return { sendConfirmation: false, reason: "opted_out" };
  if (customer?.marketingOptIn) return { sendConfirmation: false, reason: "already_enrolled" };
  if (await activePending(tx, phone, now, "marketing")) return { sendConfirmation: false, reason: "already_pending" };
  // D6: an order-texts START question is waiting: that one is answered first (one pending request per number)
  if (await activePending(tx, phone, now)) return { sendConfirmation: false, reason: "order_texts_pending" };
  await tx.insert(schema.smsReenrollRequests).values({
    phone,
    customerId: customer?.id ?? null,
    scope: "marketing",
    status: "pending",
    promptText: promoConfirmRequestSms(),
    startMessage: how,
    requestedAt: now,
    expiresAt: new Date(now.getTime() + PROMO_CONFIRM_WINDOW_HOURS * 3600 * 1000),
  });
  return { sendConfirmation: true, reason: "pending_created" };
}

export async function handlePromoYes(tx: Exec, customer: Customer, phone: string, text: string, now: Date) {
  const pending = await activePending(tx, phone, now, "marketing");
  if (!pending) return { confirmed: false, reason: "no_active_confirmation" };
  const { consentId } = await recordConsentDetailed(
    {
      phone,
      scope: "marketing",
      action: "opt_in",
      source: "sms_reply",
      method: "sms_reply",
      wording: pending.promptText,
      wordingVersion: PROMO_CONFIRM_VERSION,
      response: `texted "${text.trim()}" to the promotional confirmation sent ${easternStamp(pending.requestedAt)} (requested by ${pending.startMessage ?? "unknown"})`,
      viaPromoConfirmation: true,
    },
    tx,
  );
  await tx
    .update(schema.smsReenrollRequests)
    .set({ status: "confirmed", resolvedAt: now, resolution: `consent ${consentId}`, confirmConsentId: consentId })
    .where(eq(schema.smsReenrollRequests.id, pending.id));
  return { confirmed: true, reason: "confirmed", scope: "marketing" as const };
}

export const START_KEYWORD_WORDING = "The customer texted the keyword START to (845) 415-7585. START restores order and service texts and signs the number up for seasonal promotional texts right away, up to 5 a year, with no YES step (Abraham, decision U26, Nov 30, 2026, 12:30 AM ET).";
export const START_KEYWORD_VERSION = "start-keyword-2026-11-30";

/**
 * START (decision U26, Abraham, Nov 30, 2026, 12:30 AM ET, final; replaces Nov 29 12:13 AM "after START ask YES"):
 * texting START signs the number up right away, no YES step, as JOIN does: order and service texts come back (after a
 * STOP), and promotional texts are on. Any waiting YES question is closed. Returns whether promotions were just joined
 * (the confirmation text goes out only the first time the number ever signs up: seasonal-confirm.ts).
 */
export async function startKeyword(tx: Exec, c: { id: number; smsOptOut: boolean; marketingOptIn: boolean }, phone: string, text: string, now = new Date()): Promise<{ joined: boolean; restored: boolean }> {
  await cancelPendingReenroll(tx, phone, now, "start_u26");
  const at = now.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const response = `texted "${text.trim().slice(0, 120)}" on ${at} ET`;
  const stopped = c.smsOptOut || (await orderTextsStopped(tx, phone));
  if (stopped) {
    await tx.update(schema.customers).set({ smsOptOut: false }).where(eq(schema.customers.phone, phone)); // every record (J1)
    await recordConsentDetailed({ phone, scope: "transactional", action: "opt_in", source: "keyword", method: "keyword", keyword: "START", wording: START_KEYWORD_WORDING, wordingVersion: START_KEYWORD_VERSION, response, viaStartKeyword: true }, tx);
  }
  if (c.marketingOptIn && !c.smsOptOut) return { joined: false, restored: stopped };
  await recordConsentDetailed({ phone, scope: "marketing", action: "opt_in", source: "keyword", method: "keyword", keyword: "START", wording: START_KEYWORD_WORDING, wordingVersion: START_KEYWORD_VERSION, response, viaStartKeyword: true }, tx);
  await tx.update(schema.customers).set({ marketingOptIn: true, marketingOptInAt: now }).where(eq(schema.customers.phone, phone));
  return { joined: true, restored: stopped };
}

/** STOP: cancel any pending START confirmation for this number. */
export async function cancelPendingReenroll(tx: Exec, phone: string, now = new Date(), reason = "stop") {
  await tx
    .update(schema.smsReenrollRequests)
    .set({ status: "canceled", resolvedAt: now, resolution: reason })
    .where(and(eq(schema.smsReenrollRequests.phone, phone), eq(schema.smsReenrollRequests.status, "pending")));
}

/**
 * SMS v3: a promotional request from the website box, New booking, the pay page or staff. It records the request
 * (with how it was made and the exact wording shown) and texts the confirmation; nothing is enrolled until the
 * customer replies YES within 24 hours. Returns false when a request is already waiting, the customer is already
 * signed up, or the number replied STOP.
 */
export async function requestPromoByCustomer(phone: string, how: string): Promise<{ sent: boolean; reason: string }> {
  const { db: d, schema: s } = await import("@/lib/db");
  const { eq: eqq } = await import("drizzle-orm");
  const { sendMessage } = await import("@/lib/sms");
  let [c] = await d.select().from(s.customers).where(eqq(s.customers.phone, phone)).limit(1);
  if (!c) [c] = await d.insert(s.customers).values({ phone, name: null }).returning();
  const r = await d.transaction(async (tx) => {
    const [locked] = await tx.select().from(s.customers).where(eqq(s.customers.id, c.id)).for("update");
    return requestPromoConfirmation(tx as unknown as Exec, locked, phone, how);
  });
  if (!r.sendConfirmation) return { sent: false, reason: r.reason };
  const res = await sendMessage({ to: phone, body: promoConfirmRequestSms(), kind: "system", event: "promo_confirm_request", customerId: c.id });
  if ((res as { sent?: boolean } | undefined)?.sent !== false) return { sent: true, reason: r.reason };
  await promoConfirmNotSent(phone, c.id, (res as { error?: string }).error, how);
  return { sent: false, reason: "send_failed" };
}

/**
 * Main's finding (Dec 3, 2026): the "reply YES" promotions text was blocked or failed, so its waiting request is closed
 * ("canceled", with the reason; never deleted) and logged, and the person can ask again. Used by every path that sends it.
 */
export async function promoConfirmNotSent(phone: string, customerId: number | null, error: string | undefined, how: string): Promise<void> {
  const why = String(error ?? "unknown").slice(0, 200);
  const { db } = await import("@/lib/db");
  await db
    .update(schema.smsReenrollRequests)
    .set({ status: "canceled", resolvedAt: new Date(), resolution: `YES text not sent: ${why}` })
    .where(and(eq(schema.smsReenrollRequests.phone, phone), eq(schema.smsReenrollRequests.scope, "marketing"), eq(schema.smsReenrollRequests.status, "pending")));
  await db.insert(schema.auditLog).values({ action: "sms.promo_confirm_not_sent", entityType: "customer", entityId: customerId ? String(customerId) : null, after: { phoneLast4: phone.slice(-4), error: why, how: how.slice(0, 200) } }).catch(() => null);
}
