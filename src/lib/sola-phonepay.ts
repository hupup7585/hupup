import { signingSecret } from "@/lib/secret";
import { paymentTiming } from "@/lib/payment-timing";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import { orderPath } from "@/lib/order-path";

/**
 * Pay by card on the phone through Sola PhonePay (Abraham, Nov 14, 2026). Replaces Stripe as the main phone payment;
 * the Stripe keypad payment stays built as an Owner-only backup that is off.
 *
 * Approved plan (Abraham, Nov 15, 2026):
 * 1. After the order read-back the hotline hands the call to the payment subaccount over SIP (PCI mode is on there,
 *    never on the main account). No payment link is offered in this flow.
 * 2. The subaccount dials Sola's free PhonePay line and sends, by itself, our PIN and pound, the order total in cents
 *    and pound, and 1 to confirm. The caller only keys the card. Star brings the caller back to our line at any time.
 * 3. Back on our line, the Sola call is hung up for sure, then Sola's reporting API is checked for this try's charge:
 *    the order total = Paid; another amount = voided automatically and the Owner is emailed; none = try again.
 * 4. Try again is a menu on our line (press 1), never on Sola's line: a new Sola call with the same order amount.
 *    Six tries at most; the Owner is emailed on the fifth and sixth. Every try is logged on the order.
 * We never hear, record or store card digits: only status, amount, last 4, card type, Sola reference and time.
 */
export const PHONEPAY_NUMBER_DEFAULT = "+18334343354";
export const PHONEPAY_BACKUP_DEFAULT = "+18444227356";
/** Default digits: wait 5 seconds, the PIN, pound. Abraham sets the real sequence after his test call. */
export const PHONEPAY_DIGITS_DEFAULT = "wwwwwwwwww{pin}#wwwwwwwwwwwwwwwwwwwwwwww{amount}#wwwwwwwwww1";

export type PhonePaySettings = {
  solaPhonePayOn: boolean;
  solaDownAutoLinkOnly?: boolean;
  solaHealthDown?: boolean;
  solaPhonePayOwnerOnly: boolean;
  solaPhonePayNumber: string;
  solaPhonePayBackup: string;
  solaPhonePayDigits: string;
  paymentTestNumbers?: string;
  /** Deep check Dec 2 item 24: the Owner's phone when ADMIN_PHONE is missing (Admin; default today's number) */
  ownerPhoneFallback?: string;
};

/** The payment test list: the Owner's phone plus each number in Admin (one per line). */
export function paymentTestList(s: Partial<PhonePaySettings>, env: Record<string, string | undefined> = process.env): string[] {
  const list = String(s.paymentTestNumbers ?? "").split(/[\n,;]+/).map((x) => toE164(x.trim())).filter((x): x is string => Boolean(x));
  const owner = toE164(env.ADMIN_PHONE) ?? toE164(String(s.ownerPhoneFallback ?? "")) ?? "+18457777585";
  return [...new Set([owner, ...list])];
}

/** Is PhonePay offered to this caller right now? Off by default; Owner-test only by default. */
export function phonePayOffered(caller: string | null | undefined, s: Partial<PhonePaySettings>, env: Record<string, string | undefined> = process.env): boolean {
  if (!s.solaPhonePayOn) return false;
  // Website-First rule 4 (Admin switch, Off): never on a preview site
  if (env.VERCEL_ENV === "preview" && (s as Record<string, unknown>).previewNoMoney === true) return false;
  // Payments deep check item 20 (Admin switch, Off): Sola marked down by the health check = the payment link instead
  // (review fix, Dec 3, 2026: only while the health check is on; with it off nothing can clear the mark)
  if (s.solaDownAutoLinkOnly === true && s.solaHealthDown === true && (s as Record<string, unknown>).solaHealthCheck === true) return false;
  // The hotline dials PhonePay itself (Abraham, Nov 17, 2026): only the PIN is needed, no payment subaccount
  if (!env.SOLA_PHONEPAY_PIN) return false;
  // Payments open question PA-28 (Dec 2, 2026), option (c): the Owner's own number only (not the test numbers). Off by
  // default: the "Only test calls" box decides, as today (unticked = every caller, ticked = the test numbers)
  if ((s as Record<string, unknown>).solaPhonePayOwnerNumberOnly === true) {
    const c = toE164(caller);
    return Boolean(c && c === (toE164(env.ADMIN_PHONE) ?? "+18457777585"));
  }
  if (s.solaPhonePayOwnerOnly !== false) {
    const c = toE164(caller);
    return Boolean(c && paymentTestList(s, env).includes(c));
  }
  return true;
}

/**
 * The digits sent to PhonePay (Twilio sendDigits). Tokens: {pin}, {amount} (dollars and cents with no point, 230.00
 * = 23000), {dollars} (whole dollars, 230), {order} (order number, 1438). "w" waits half a second. Only 0-9, * , # and
 * w may remain; anything else is refused so a typo can never send stray tones.
 */
export function buildSendDigits(template: string, v: { pin: string; amountCents: number; orderNumber: string }): string {
  const out = (template || PHONEPAY_DIGITS_DEFAULT)
    .replace(/\s+/g, "")
    .replace(/\{pin\}/gi, v.pin.replace(/\D/g, ""))
    .replace(/\{amount\}/gi, String(Math.round(v.amountCents)))
    .replace(/\{dollars\}/gi, String(Math.floor(v.amountCents / 100)))
    .replace(/\{order\}/gi, v.orderNumber.replace(/\D/g, ""));
  if (!/^[0-9*#wW]*$/.test(out)) throw new Error("The PhonePay digits may hold only numbers, star, pound, w (half a second wait) and {pin}, {amount}, {dollars}, {order}.");
  if (out.length > 120) throw new Error("The PhonePay digits are too long (120 at most).");
  return out;
}

/** Check a template before saving (Admin). Returns an error or null. */
export function digitsTemplateError(template: string): string | null {
  try {
    buildSendDigits(template, { pin: "1234", amountCents: 23000, orderNumber: "1438" });
    // Deep check 0600 M61: also with the longest values a real call can use (a 12-digit PIN, $99,999.00, a 7-digit
    // order number), so a template that only fits short sample values is refused here, not in the middle of a call
    buildSendDigits(template, { pin: "9".repeat(12), amountCents: 9_999_900, orderNumber: "9999999" });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** The order travels to the subaccount in SIP headers, signed so it can't be changed on the way. */
export type PayKind = "order" | "custom";
const sig = (orderId: number, callSid: string, cents: number, kind: PayKind) =>
  createHmac("sha256", signingSecret()).update(`sola-phonepay:${kind}:${orderId}:${callSid}:${cents}`).digest("hex").slice(0, 32);

/** orderId 0 = an Owner custom charge with no order number. */
export function phonePaySipUri(orderId: number, callSid: string, cents: number, env: Record<string, string | undefined> = process.env, kind: PayKind = "order"): string {
  return `sip:phonepay@${env.TWILIO_PAY_SIP_DOMAIN}?X-Hup-Mode=phonepay&X-Hup-Kind=${kind}&X-Hup-Order=${orderId}&X-Hup-Call=${encodeURIComponent(callSid)}&X-Hup-Cents=${cents}&X-Hup-Sig=${sig(orderId, callSid, cents, kind)}`;
}

export function verifyPhonePaySip(body: Record<string, string>): { orderId: number; mainCallSid: string; cents: number; kind: PayKind } | null {
  if (body["SipHeader_X-Hup-Mode"] !== "phonepay") return null;
  const kind: PayKind = body["SipHeader_X-Hup-Kind"] === "custom" ? "custom" : "order";
  const orderId = Number(body["SipHeader_X-Hup-Order"]);
  const cents = Number(body["SipHeader_X-Hup-Cents"]);
  const mainCallSid = body["SipHeader_X-Hup-Call"] ?? "";
  const got = Buffer.from(body["SipHeader_X-Hup-Sig"] ?? "");
  if (!Number.isInteger(orderId) || orderId < (kind === "custom" ? 0 : 1) || !Number.isInteger(cents) || cents <= 0 || !mainCallSid) return null;
  const want = Buffer.from(sig(orderId, mainCallSid, cents, kind));
  return want.length === got.length && timingSafeEqual(want, got) ? { orderId, mainCallSid, cents, kind } : null;
}

/* ---- Owner custom charge (owner voicemail menu, key 7; Abraham, Nov 14, 2026) ---- */

/** Typed as dollars and cents with no point: 12500 = $125.00. Allowed: $1.00 up to the cap from Admin. */
export function parseCustomAmount(digits: string | null | undefined, capCents: number): number | null {
  const d = (digits ?? "").trim();
  if (!/^\d{3,7}$/.test(d)) return null;
  const cents = Number(d);
  return cents >= 100 && cents <= capCents ? cents : null;
}

/** For the read-back: "125 dollars and 0 cents". */
export function amountParts(cents: number) {
  return { dollars: Math.floor(cents / 100), cents: cents % 100 };
}

/* ---- Attempts (Admin shows the last 20; never any card data) ---- */

/** Q19: the days of this booking still waiting for payment before a payment is counted (only those are flagged). */
async function waitingDayIds(orderId: number): Promise<number[]> {
  const g = await (await import("@/lib/orders")).getPaymentGroup(orderId);
  return (g?.orders ?? []).filter((d) => ["PENDING_PAYMENT", "HOLD", "CANCELLED"].includes(d.order.status)).map((d) => d.order.id);
}

export async function startAttempt(orderId: number | null, callSid: string, amountCents: number, kind: PayKind = "order") {
  const [row] = await db.insert(schema.phonepayAttempts).values({ orderId: orderId || null, callSid, amountCents, kind }).returning();
  return row;
}

export async function finishAttempt(id: number, r: { matched: boolean; solaRef?: string | null; last4?: string | null; cardType?: string | null; note?: string | null }) {
  await db
    .update(schema.phonepayAttempts)
    .set({ endedAt: new Date(), matched: r.matched, solaRef: r.solaRef ?? null, last4: r.last4 && /^\d{4}$/.test(r.last4) ? r.last4 : null, cardType: r.cardType?.slice(0, 30) ?? null, note: r.note?.slice(0, 300) ?? null })
    .where(eq(schema.phonepayAttempts.id, id));
}

export async function recentAttempts(limit = 20) {
  return db.select().from(schema.phonepayAttempts).orderBy(desc(schema.phonepayAttempts.startedAt)).limit(limit);
}

export async function openAttemptFor(callSid: string, orderId: number) {
  const [row] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.callSid, callSid)).orderBy(desc(schema.phonepayAttempts.id)).limit(1);
  return row && (row.orderId ?? 0) === orderId && !row.endedAt ? row : null;
}

/* ---- Finding the payment in Sola ---- */

/** "2026-11-14 15:04:05" in New York time (Sola's reports) to a real time, daylight saving included. */
export function easternToDate(s: string): Date {
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s.trim());
  // also "11/14/2026 3:04:05 PM" (US style), in case Sola's report uses it
  const us = m ? null : /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i.exec(s.trim());
  if (us) {
    let h = +us[4] % (us[7] ? 12 : 24);
    if (us[7]?.toUpperCase() === "PM") h += 12;
    m = ["", us[3], us[1].padStart(2, "0"), us[2].padStart(2, "0"), String(h), us[5], us[6]] as unknown as RegExpExecArray;
  }
  if (!m) return new Date(NaN);
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const off = (d: number) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "longOffset" }).formatToParts(new Date(d)).find((x) => x.type === "timeZoneName")?.value ?? "GMT-05:00";
    const mm = /GMT([+-])(\d{2}):(\d{2})/.exec(p);
    return mm ? (mm[1] === "-" ? -1 : 1) * (+mm[2] * 60 + +mm[3]) : -300;
  };
  // Deep check Nov 29 S50: the offset is the one in force at the real moment, not at the wall time read as UTC (that was
  // an hour off for a few hours after each clock change: Sola's report times and staff holds "until" a time)
  const first = asUtc - off(asUtc) * 60_000;
  const second = off(first);
  return new Date(second === off(asUtc) ? first : asUtc - second * 60_000);
}

export type SolaTxn = { refNum: string; amountCents: number; at: Date; invoice: string | null; last4: string | null; cardType: string | null; approved: boolean; command?: string | null; voided?: boolean; refundedCents?: number; origRefNum?: string | null };

/**
 * Sola (Cardknox) reporting API: POST https://x1.cardknox.com/reportjson, xCommand "Report:Approved" with xBeginDate
 * and xEndDate (Eastern time, "YYYY-MM-DD HH:MM:SS"). Read-only; uses SOLA_API_KEY. Confirm the field names against
 * Sola's docs on the first real test (Abraham's test call).
 */
export async function solaApprovedBetween(from: Date, to: Date, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, timeoutMs = 5_000): Promise<SolaTxn[]> {
  const key = env.SOLA_API_KEY;
  if (!key) throw new Error("Not active yet: SOLA_API_KEY isn't in Vercel.");
  const et = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" }).replace("T", " ");
  const res = await fetcher("https://x1.cardknox.com/reportjson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: "Report:Approved", xBeginDate: et(from), xEndDate: et(to) }),
    // Main session, Nov 29 (with the order 1094 safety net): a slow Sola report never holds a call's payment check, the
    // hold release or an Admin page open; it fails after 5 s like any lookup error (the card-not-confirmed path, the
    // hold kept for the next run), as the payment watcher's own report call already does (phonepay-watch.ts)
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xReportData?: Record<string, string>[] };
  if (j.xResult && j.xResult !== "S") throw new Error(`Sola report: ${j.xError || j.xResult}`);
  return (j.xReportData ?? []).map((r) => ({
    refNum: String(r.xRefNum ?? ""),
    amountCents: Math.round(Number(r.xAmount ?? 0) * 100),
    at: easternToDate(String(r.xEnteredDate ?? "")),
    invoice: r.xInvoice ? String(r.xInvoice) : null,
    last4: (String(r.xMaskedCardNumber ?? "").match(/(\d{4})\s*$/) ?? [])[1] ?? null,
    cardType: r.xCardType ? String(r.xCardType) : null,
    approved: String(r.xResponseResult ?? r.xStatus ?? "Approved").toLowerCase().startsWith("approv") || !r.xResponseResult,
    // Deep check Nov 29 14:58 V39-2: the kind of transaction and whether it was voided, so a voided sale or a refund in
    // the approved report is never counted as a card payment
    command: r.xCommand ? String(r.xCommand) : null,
    voided: /^(1|true|yes)$/i.test(String(r.xVoid ?? "")) || /void/i.test(String(r.xStatus ?? "")),
    // W20b (Dec 1, 2026): what Sola says was given back on a sale, and the sale a refund or void row belongs to. Sola's
    // exact field names are not confirmed from here, so the usual Cardknox names are all read; givenBackRefs below also
    // works without them (a refund row on the same order invoice)
    refundedCents: Math.max(0, Math.round(Number(r.xRefundedAmount ?? r.xRefundAmount ?? r.xAmountRefunded ?? 0) * 100) || 0),
    origRefNum: String(r.xRefNumOriginal ?? r.xOriginalRefNum ?? r.xRefNumOrig ?? r.xOrigRefNum ?? r.xRefNumParent ?? "").trim() || null,
  }));
}

/** A refund, void, credit or return in Sola's report: money given back (or a sale undone), never a payment. */
export function isUndoTxn(t: Pick<SolaTxn, "command" | "amountCents" | "approved">): boolean {
  if (!t.approved) return false;
  return t.amountCents < 0 || (Boolean(t.command) && /refund|void|credit|returned/i.test(t.command!));
}

/**
 * W20b (Dec 1, 2026): sales given back inside Sola's own site (refunded or voided there, not from Admin). Such a sale
 * is never recorded as a payment by the sweep or the order checks. A sale counts as given back when
 *  - Sola marks it voided or shows an amount refunded on it, or
 *  - a refund or void row names it as its original sale, or
 *  - a refund or void row we did not send ourselves (`ours`: the Sola references of Admin's own refunds) carries the
 *    same order invoice and comes after it (Sola's report cannot always tie a refund to its sale; then every sale of
 *    that order up to the refund is held for staff to check: a real payment is listed, never marked unpaid).
 */
export function givenBackRefs(txns: SolaTxn[], ours: Set<string> = new Set()): Set<string> {
  const out = new Set<string>();
  const undo = txns.filter((t) => isUndoTxn(t) && !ours.has(t.refNum));
  const named = new Set(undo.map((t) => t.origRefNum).filter((x): x is string => Boolean(x)));
  for (const t of txns) {
    if (!t.refNum || isUndoTxn(t)) continue;
    if (t.voided || (t.refundedCents ?? 0) > 0 || named.has(t.refNum)) {
      out.add(t.refNum);
      continue;
    }
    const inv = (t.invoice ?? "").trim().toUpperCase();
    if (inv && undo.some((u) => !u.origRefNum && (u.invoice ?? "").trim().toUpperCase() === inv && u.at.getTime() >= t.at.getTime() - 60_000)) out.add(t.refNum);
  }
  return out;
}

/**
 * A card sale that still stands: not voided, not a refund, void, credit or adjustment (no kind given: a sale, as before).
 * Deep check Nov 30 17:58 D7: an authorization only (cc:authonly) moves no money, so it is never a payment; the capture
 * that follows it does move the money and still counts.
 */
export function isSaleTxn(t: Pick<SolaTxn, "command" | "voided" | "amountCents">): boolean {
  if (t.voided || t.amountCents <= 0) return false;
  // Payments audit (Dec 3, 2026): only an authorization that moves no money is left out (cc:authonly, a pre-auth); a
  // plain "auth" also dropped cc:postauth, a real charge made with an authorization code, so it was never found
  return !t.command || !/refund|void|credit|adjust|save|returned|auth[\s_-]?only|pre[\s_-]?auth/i.test(t.command);
}

/**
 * Which Sola payment is this caller's? Same amount to the cent, made during the call window; the order number wins
 * when PhonePay passes one. Two equal candidates and no order number = no match (staff check it; never a guess).
 */
export function pickMatch(txns: SolaTxn[], want: { amountCents: number; orderNumber: string; from: Date; to: Date }, alreadyUsed: Set<string> = new Set()): { match: SolaTxn | null; reason: "found" | "not_found" | "amount_mismatch" | "ambiguous" } {
  const inWindow = txns.filter((t) => t.approved && isSaleTxn(t) && t.refNum && !alreadyUsed.has(t.refNum) && t.at >= new Date(want.from.getTime() - 60_000) && t.at <= new Date(want.to.getTime() + 120_000));
  const byInvoice = inWindow.filter((t) => t.invoice && t.invoice.replace(/\D/g, "") === want.orderNumber);
  if (byInvoice.length === 1) return byInvoice[0].amountCents === want.amountCents ? { match: byInvoice[0], reason: "found" } : { match: null, reason: "amount_mismatch" };
  // Code audit M7 (Nov 24, 2026): matching by amount never takes a payment made for another order (its Invoice is
  // one of our order numbers: a website link or the staff POS), so a custom charge cannot claim a customer's payment
  const byAmount = inWindow.filter((t) => t.amountCents === want.amountCents && isPhonePayInvoice(t.invoice));
  if (byAmount.length === 1) return { match: byAmount[0], reason: "found" };
  if (byAmount.length > 1) return { match: null, reason: "ambiguous" };
  return { match: null, reason: inWindow.some((t) => isPhonePayInvoice(t.invoice)) ? "amount_mismatch" : "not_found" };
}

export async function usedSolaRefs(refs?: string[]): Promise<Set<string>> {
  // Payments deep check Dec 2 item 10: given the references just read from Sola's report, only those are looked up
  // (an IN list), never both whole tables on every card check; no list = everything, as before
  const list = refs ? [...new Set(refs.filter(Boolean))] : null;
  if (list && !list.length) return new Set();
  const rows = await db.select({ ref: schema.phonepayAttempts.solaRef }).from(schema.phonepayAttempts).where(list ? inArray(schema.phonepayAttempts.solaRef, list) : undefined);
  // Code audit M7: a Sola payment already recorded on any order is used too (website link or staff POS payments)
  const paid = await db.select({ ref: schema.orders.solaRefNum }).from(schema.orders).where(list ? inArray(schema.orders.solaRefNum, list) : isNotNull(schema.orders.solaRefNum));
  return new Set([...rows.map((r) => r.ref), ...paid.map((r) => r.ref)].filter((r): r is string => Boolean(r)));
}

export const phonePayAdminUrl = () => `${config.baseUrl()}/admin/phone/phonepay`;

/** PhonePay payments are Sola payments: refunds, the books and reports treat them like any Sola payment. */
export const PHONEPAY_METHOD = "sola_phonepay";
export const isSolaMethod = (m: string | null | undefined) => m === "sola" || m === PHONEPAY_METHOD || m === "sola_phonepay_custom";
export const PHONEPAY_CUSTOM_METHOD = "sola_phonepay_custom";
export const paymentSourceLabel = (m: string | null | undefined) =>
  m === PHONEPAY_CUSTOM_METHOD ? "Phone, custom charge (owner)" : m === PHONEPAY_METHOD ? "Phone (Sola PhonePay)" : m === "sola" ? "Sola payment link" : m === "stripe" ? "Phone (Stripe keypad)" : m === "bank" ? "Bank Transfer" : m ? m.charAt(0).toUpperCase() + m.slice(1) : "";

// Payments deep check Dec 2 item 11: the old matchPhonePay (no callers since the card retry flow) was taken out.

/* ---- Card payment on the phone line, approved plan (Abraham, Nov 15, 2026) ---- */


/**
 * Which Sola charge belongs to this card try? PhonePay sends no invoice number, and after an invalid card Sola asks for
 * the amount again, so the caller could key a different amount. This try's charges are the approved Sola charges made
 * between the start of the try and now (plus 2 minutes), not used before, with no invoice number (the website link
 * and the staff POS always send our order number, so a charge without one is a PhonePay charge).
 * - one or more for exactly the order total: the first is the payment ("paid"); any others are wrong
 * - none for the order total but some for other amounts: "wrong_amount" (they are voided)
 * - none: "none"
 */
export function classifyTry(
  txns: SolaTxn[],
  want: { amountCents: number; from: Date; to: Date; phone?: string | null; notBefore?: Date | null; orderNumber?: string | null },
  used: Set<string>,
): { kind: "paid" | "ambiguous" | "wrong_amount" | "none"; paid: SolaTxn | null; matches: SolaTxn[]; wrong: SolaTxn[]; byPhone: boolean; byOrder?: boolean } {
  // Payments deep check Dec 2 item 5 (phonePayMatchByOrder, Off): Sola's Invoice holding this order's number (keyed to
  // Sola with {order} in the PhonePay digits) makes the charge this caller's, before the phone and the amount
  const forOrder = (t: SolaTxn) => Boolean(want.orderNumber) && invoiceIsOrderNumber(t.invoice, want.orderNumber);
  // This try's own window: from when its call to Sola started to now (Abraham, Nov 18, 2026: never guess)
  let mine = txns
    // Extra check HS1: never a charge from before this call's previous try ended (that try already handled it: a wrong
    // amount it voided is not voided again, with a false "could NOT be voided" email)
    // Deep check Nov 30 W (V39-2 rest): only a card sale that still stands; a refund or voided sale in the window is never
    // the caller's payment (it marked the order Paid with no money) and never a "wrong amount" to void (a refund cancelled)
    .filter((t) => t.approved && isSaleTxn(t) && t.refNum && !used.has(t.refNum) && (isPhonePayInvoice(t.invoice) || forOrder(t)) && t.at >= new Date(want.from.getTime() - 30_000) && (!want.notBefore || t.at >= want.notBefore) && t.at <= new Date(want.to.getTime() + 60_000))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  // The customer's phone in Sola's Invoice field: only charges with that phone are this caller's
  const phone = (want.phone ?? "").replace(/\D/g, "").slice(-10);
  const byOrder = mine.some(forOrder);
  const byPhone = byOrder || (Boolean(phone) && mine.some((t) => (t.invoice ?? "").replace(/\D/g, "").slice(-10) === phone));
  if (byOrder) mine = mine.filter(forOrder);
  else if (byPhone) mine = mine.filter((t) => (t.invoice ?? "").replace(/\D/g, "").slice(-10) === phone);
  const withPhone = <T extends object>(r: T) => ({ ...r, byPhone, ...(byOrder ? { byOrder } : {}) });
  // Safer check (Abraham, Nov 15, 2026): the exact order total, and only one such charge
  const matches = mine.filter((t) => t.amountCents === want.amountCents);
  const wrong = mine.filter((t) => t.amountCents !== want.amountCents);
  if (matches.length > 1) return withPhone({ kind: "ambiguous" as const, paid: null, matches, wrong });
  if (matches.length === 1) return withPhone({ kind: "paid" as const, paid: matches[0], matches, wrong });
  return withPhone({ kind: wrong.length ? ("wrong_amount" as const) : ("none" as const), paid: null, matches, wrong });
}

/**
 * Is this a PhonePay charge by its Invoice field? Empty, or a phone number (Sola fills in the calling number; our call
 * to Sola comes from the hotline). Never one of our order numbers (the website link and the staff POS send those).
 * Abraham, Nov 17, 2026: Sola puts a phone number in Invoice, so "empty only" would miss every PhonePay payment.
 */
export function invoiceIsOrderNumber(invoice: string | null | undefined, orderNumber: string | null | undefined): boolean {
  const n = String(orderNumber ?? "").replace(/\D/g, "");
  const inv = String(invoice ?? "").trim();
  // just the number (1438), as PhonePay's order digits send it. Review fix (Dec 3, 2026): never HU-1438, the invoice
  // of the website payment link and the staff POS, so a link or POS sale is never taken for the caller's phone charge
  // (and never voided as a wrong amount); never a phone number that ends in it
  return Boolean(n) && inv === n;
}

export function isPhonePayInvoice(invoice: string | null | undefined): boolean {
  const d = (invoice ?? "").replace(/\D/g, "");
  return d.length === 0 || d.length === 10 || (d.length === 11 && d.startsWith("1"));
}

/** Void a Sola charge (Sola gateway, cc:void). Only used for a PhonePay charge that is not the order total. */
export async function solaVoid(refNum: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, timeoutMs = paymentTiming("payVoidTimeoutMs")): Promise<{ ok: boolean; error: string | null }> {
  const pm = await import("@/lib/preview-money");
  if (await pm.previewBlocksMoney(env)) return { ok: false, error: pm.PREVIEW_MONEY_MESSAGE };
  const key = env.SOLA_API_KEY;
  if (!key) return { ok: false, error: "SOLA_API_KEY isn't in Vercel." };
  try {
    const res = await fetcher("https://x1.cardknox.com/gatewayjson", {
      method: "POST",
      // Phone Line item 3 (Dec 1, 2026): a void never holds the caller's line; no answer in time = "could NOT be voided"
      // (the Owner is emailed to check it in Sola), never a dropped call
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: "cc:void", xRefNum: refNum }),
    });
    const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xStatus?: string };
    return j.xResult === "A" ? { ok: true, error: null } : { ok: false, error: j.xError || j.xStatus || `Sola answered ${res.status}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * Payments question 5 (Website-First p7 "no automatic money movement"; conflict 2 of the Payments plan, built Dec 3,
 * 2026): Admin "Every Void Waits for the Owner" (everyVoidWaitsForOwner, Off = today). The system's own voids (a wrong
 * phone amount, an unconfirmed phone charge after a link payment, a charge found on a released order, a late Sola sale
 * after a Stripe backup payment) go through here. On: Sola is never asked; the void is refused like one Sola did not
 * answer, so each caller's own "could NOT be voided, please void or refund it in Sola" email reaches the Owner. A void
 * staff start themselves (Admin's Sola void) does not come here.
 */
export const VOID_WAITS_MESSAGE = 'the Owner\'s switch "Every Void Waits for the Owner" is on, so nothing was voided automatically';
export async function autoSolaVoid(refNum: string, fetcher: typeof fetch = fetch, orderId?: number | null): Promise<{ ok: boolean; error: string | null }> {
  let waits = false;
  try {
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    waits = st.everyVoidWaitsForOwner === true || st.everyVoidWaitsForOwner === "true";
  } catch {
    waits = false;
  }
  if (!waits) return solaVoid(refNum, fetcher);
  await db.insert(schema.auditLog).values({ action: "payment.auto_void_waits", entityType: "order", entityId: orderId != null ? String(orderId) : null, after: { solaRef: refNum, switch: "everyVoidWaitsForOwner" } }).catch(() => undefined);
  return { ok: false, error: VOID_WAITS_MESSAGE };
}

/** Deep check 06:00 M26: did this call count the payment (not only find it already counted)? Then the paid notice goes out. */
function newlyCounted(rows: object[]): boolean {
  // Phone pass 4 #2: a second charge on an order already paid in full (overpaid) sends the customer no new "paid"
  // notice (the Owner is emailed to refund it), as markPaid says
  return rows.some((r) => !("duplicate" in r && r.duplicate) && !("overpaid" in r && r.overpaid));
}

/** Make sure the payments subaccount's call to Sola is fully hung up (and anything it dialed). Best effort, quiet. */
export async function endPayLeg(paySid: string | null | undefined, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env) {
  const acct = env.TWILIO_PAY_ACCOUNT_SID;
  const tok = env.TWILIO_PAY_AUTH_TOKEN;
  if (!paySid || !acct || !tok) return;
  const auth = `Basic ${Buffer.from(`${acct}:${tok}`).toString("base64")}`;
  const base = `https://api.twilio.com/2010-04-01/Accounts/${acct}/Calls`;
  const end = (sid: string) =>
    fetcher(`${base}/${sid}.json`, { method: "POST", headers: { authorization: auth, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ Status: "completed" }) }).catch(() => null);
  try {
    const kids = (await (await fetcher(`${base}.json?ParentCallSid=${paySid}&Status=in-progress`, { headers: { authorization: auth } })).json().catch(() => ({}))) as { calls?: { sid: string }[] };
    for (const c of kids.calls ?? []) await end(c.sid);
    const me = (await (await fetcher(`${base}/${paySid}.json`, { headers: { authorization: auth } })).json().catch(() => ({}))) as { status?: string };
    if (me.status && !["completed", "canceled", "failed", "busy", "no-answer"].includes(me.status)) await end(paySid);
  } catch {
    /* the call is already over */
  }
}

/**
 * After one card try (the caller pressed star or Sola hung up): look in Sola for this try's charge, up to 3 times.
 * paid = the order is marked paid; wrong_amount = voided, not paid, the Owner is emailed; none = no charge.
 * Every try is logged on the order (time and result; never card numbers).
 */
/** The whole after-call payment check stays under this (Twilio waits 15 seconds for our answer). */
export const CHECK_BUDGET_MS = 9_000;
/** The caller hears our answer within this, whatever else runs after a paid try (the rest finishes after the reply). */
export const ANSWER_BUDGET_MS = 12_000;
/** One Sola void never waits longer than this. */
export const VOID_TIMEOUT_MS = 5_000;

/** The report's sales plus the notices' sales, each Sola reference once (the report's copy kept). */
export function mergeTxns(report: SolaTxn[], extra: SolaTxn[]): SolaTxn[] {
  const seen = new Set(report.map((t) => t.refNum));
  return [...report, ...extra.filter((t) => t.approved !== false && !seen.has(t.refNum))];
}

export async function checkPhonePayTry(orderId: number, attemptId: number, dueCents: number, deps: { fetcher?: typeof fetch; waitMs?: number; now?: () => Date; recheck?: boolean; quiet?: boolean; looks?: number; extraTxns?: SolaTxn[]; holdDecline?: boolean } = {}): Promise<{ result: "paid" | "wrong_amount" | "none" | "check_failed" | "unclear"; held?: boolean }> {
  const { getPaymentGroup, markGroupPaid, orderNumber } = await import("@/lib/orders");
  const { recordPaymentResult, paymentReceivedNotices } = await import("@/lib/payment-result");
  const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  const started = attempt?.startedAt ?? new Date(Date.now() - 15 * 60_000);
  // Deep check 06:00 M10: an earlier try of this order whose charge Sola could not be checked (check_failed) may have
  // gone through. Its time is looked at too, so that charge is found (paid once) or, with a second charge, both are
  // set aside as unclear (Owner emailed, voided after a later payment); never left unseen and never voided.
  const unchecked = await db
    .select({ startedAt: schema.phonepayAttempts.startedAt })
    .from(schema.phonepayAttempts)
    .where(and(eq(schema.phonepayAttempts.orderId, orderId), eq(schema.phonepayAttempts.result, "check_failed"), gte(schema.phonepayAttempts.startedAt, new Date(started.getTime() - paymentTiming("payCheckFailedWindowMinutes") * 60_000))));
  const from = new Date(Math.min(started.getTime(), ...unchecked.map((u) => u.startedAt.getTime())));
  // Extra check HS1: charges from before this call's previous try ended are that try's (not when an earlier try's check
  // failed: then its charge must still be found here, deep check 06:00 M10)
  const { previousTryEnd } = await import("@/lib/phonepay-watch");
  const notBefore = attempt && !unchecked.length ? await previousTryEnd(attempt) : null;
  const num = orderNumber(orderId);
  const group = await getPaymentGroup(orderId);
  const ids = group?.orders.map((d) => d.order.id) ?? [orderId];
  // Deep check 09:00 P1 (M10 completed): charges an earlier try of this order already set aside as unclear are not
  // counted again (they are voided once a try goes through), so one unclear try never makes every later try unclear
  const setAside = (await db.select({ id: schema.phonepayAttempts.id, refs: schema.phonepayAttempts.unclearRefs }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.orderId, orderId)))
    .filter((r) => r.id !== attemptId)
    .flatMap((r) => (r.refs ?? "").split(",").filter(Boolean));
  let c: ReturnType<typeof classifyTry> | null = null;
  let failed = "";
  const matchByOrder = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).phonePayMatchByOrder === true;
  // Hotline deep check B item 3 (Dec 1, 2026): the caller waits in silence while Sola is checked, and Twilio drops the
  // call after 15 seconds, so the whole check (up to 3 looks) stays under CHECK_BUDGET_MS: shorter waits between looks,
  // and each look of Sola's report gets only the time left (a slow Sola = "could not be checked", never a dropped call)
  const checkStart = Date.now();
  // Wait for Sola (Abraham, Dec 3, 2026, 3:19 PM ET; switch solaWaitBeforeDeclineOn, Off): the wait looks once at a
  // time (looks: 1) and also counts Sola's own notices for phone payments (extraTxns), matched by the same rules
  const looks = deps.looks ?? 3;
  for (let i = 0; i < looks && c?.kind !== "paid"; i++) {
    const left = paymentTiming("payCheckBudgetMs") - (Date.now() - checkStart);
    if (i && left < 2_500) break;
    if (i) await new Promise((r) => setTimeout(r, Math.min(deps.waitMs ?? 2000, Math.max(0, left - 2_000))));
    try {
      const now = deps.now?.() ?? new Date();
      const lookMs = Math.max(1_500, Math.min(5_000, paymentTiming("payCheckBudgetMs") - (Date.now() - checkStart)));
      const report = await solaApprovedBetween(new Date(from.getTime() - 60_000), now, deps.fetcher, process.env, lookMs);
      // a notice counts only with this caller's phone (or this order's number) on it: this order and this try only
      const ten = (attempt?.callerPhone ?? "").replace(/\D/g, "").slice(-10);
      const ours = (t: SolaTxn) => (Boolean(ten) && (t.invoice ?? "").replace(/\D/g, "").slice(-10) === ten) || invoiceIsOrderNumber(t.invoice, num);
      const txns = mergeTxns(report, (deps.extraTxns ?? []).filter((t) => ours(t) && t.at.getTime() >= from.getTime() - 60_000 && t.at.getTime() <= now.getTime()));
      const used = await usedSolaRefs(txns.map((t) => t.refNum));
      for (const r of setAside) used.add(r);
      c = classifyTry(txns, { amountCents: dueCents, from, to: now, phone: attempt?.callerPhone, notBefore, orderNumber: matchByOrder ? num : null }, used); // HS1 (happy-dirac): never a charge from before this call's previous try ended
      failed = "";
    } catch (e) {
      failed = (e as Error).message.slice(0, 200);
    }
  }
  // Extra check Pay1: once a try has looked back over the earlier "could not be checked" tries, they are marked as
  // seen, so the next try looks at its own time only (before, every later try saw the same old charges again, came out
  // "unclear" every time, and the caller could be charged three times with nothing counted or voided)
  if (c && unchecked.length)
    await db
      .update(schema.phonepayAttempts)
      .set({ result: "check_failed_seen" })
      .where(and(eq(schema.phonepayAttempts.orderId, orderId), eq(schema.phonepayAttempts.result, "check_failed"), gte(schema.phonepayAttempts.startedAt, new Date(started.getTime() - paymentTiming("payCheckFailedWindowMinutes") * 60_000))));
  const mail = async (subject: string, text: string) => {
    const to = config.adminEmail();
    if (!to) return;
    const { sendEmail } = await import("@/lib/notify");
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, subject, `${text}\n\n${config.baseUrl()}${orderPath(orderId)}`).catch(() => null);
  };
  // Deep check Nov 29 08:58 D31: the pay page's re-check of an old try (every time the link is opened, link-preview
  // bots too) does not email the same "could not be confirmed / checked" news again when the try's result is unchanged
  const prevResult = attempt?.result;
  const news = (r: string) => !(deps.recheck && prevResult === r);
  // Never guess (Abraham, Nov 18, 2026). Not certain = two or more charges of exactly this amount in this try's window,
  // or one charge without this caller's phone in Invoice while another caller was paying the same amount at the same
  // time. Then nothing is marked paid or voided now; the caller hears box 147 and may try again. The unclear charges
  // are kept on this try and voided automatically once a later try goes through (paid branch below).
  const sameTime = await db
    .select({ callSid: schema.phonepayAttempts.callSid, amountCents: schema.phonepayAttempts.amountCents, startedAt: schema.phonepayAttempts.startedAt, endedAt: schema.phonepayAttempts.endedAt })
    .from(schema.phonepayAttempts)
    .where(gte(schema.phonepayAttempts.startedAt, new Date(from.getTime() - 15 * 60_000)));
  const rivalSameAmount = sameTime.some((o) => o.callSid !== attempt?.callSid && o.amountCents === dueCents && (!o.endedAt || o.endedAt >= from));
  // Deep check 09:00 P1 (M10 completed): two charges of the total only because the window reached back to an earlier
  // try of this order that Sola could not check: both are this order's (no other caller paying the same amount, or
  // this caller's phone on them). This try's own charge is the payment; the earlier try's charge is set aside on this
  // try and voided right after (voidUnclearAfterPaid), so the caller is charged once, never once per try
  let reachedBack: string[] = [];
  if (c?.kind === "ambiguous" && unchecked.length && (c.byPhone || !rivalSameAmount)) {
    const ownFrom = started.getTime() - 30_000;
    const own = c.matches.filter((t) => t.at.getTime() >= ownFrom);
    const earlier = c.matches.filter((t) => t.at.getTime() < ownFrom);
    if (own.length === 1 && earlier.length) {
      reachedBack = earlier.map((t) => t.refNum);
      await db.update(schema.phonepayAttempts).set({ unclearRefs: reachedBack.join(",") }).where(eq(schema.phonepayAttempts.id, attemptId));
      c = { ...c, kind: "paid", paid: own[0] };
    }
  }
  if (c && (c.kind === "ambiguous" || (c.kind === "paid" && !c.byPhone && rivalSameAmount))) {
    const refs = c.matches.map((t) => t.refNum);
    await db.update(schema.phonepayAttempts).set({ result: "unclear", unclearRefs: refs.join(",") }).where(eq(schema.phonepayAttempts.id, attemptId));
    await finishAttempt(attemptId, { matched: false, note: "Payment could not be confirmed (box 147)" });
    if (news("unclear")) await mail(
      `Hup Up Attractions: phone payment could not be confirmed, order #${num}`,
      `A caller paying order #${num} ($${(dueCents / 100).toFixed(2)}) by phone could not be matched for certain:\n\n${c.matches.map((t) => `$${(t.amountCents / 100).toFixed(2)}, Sola reference ${t.refNum}, card ending ${t.last4 ?? "?"}, Invoice ${t.invoice ?? "(empty)"}`).join("\n")}\n\nNothing was marked paid. The caller was asked to try again; if a later try goes through, these charges are voided automatically and you get another email.`,
    );
    return { result: "unclear" };
  }
  // A charge that is not the order total: voided automatically only when it is the only one in this try's window and
  // no other caller was paying by phone at the same time; otherwise left alone and the Owner is emailed
  const others = await db
    .select({ id: schema.phonepayAttempts.id, callSid: schema.phonepayAttempts.callSid, endedAt: schema.phonepayAttempts.endedAt })
    .from(schema.phonepayAttempts)
    .where(gte(schema.phonepayAttempts.startedAt, new Date(from.getTime() - 15 * 60_000)));
  const someoneElse = others.some((o) => o.callSid !== attempt?.callSid && (!o.endedAt || o.endedAt >= from));
  // Hotline deep check B item 12 (Dec 1, 2026): only a charge that clearly belongs to this caller (this caller's phone in
  // Sola's Invoice field) is voided by itself; a charge typed by staff in Sola during the try, or with no phone, is never
  // voided automatically: the Owner is emailed to check it
  const callerTen = (attempt?.callerPhone ?? "").replace(/\D/g, "").slice(-10);
  const isCallers = (t: { invoice: string | null }) => (Boolean(callerTen) && (t.invoice ?? "").replace(/\D/g, "").slice(-10) === callerTen) || (matchByOrder && invoiceIsOrderNumber(t.invoice, num));
  const safeToVoid = (c?.wrong.length ?? 0) === 1 && !someoneElse && isCallers(c!.wrong[0]);
  const voids: string[] = [];
  for (const t of c?.wrong ?? []) {
    if (!safeToVoid) {
      voids.push(`$${(t.amountCents / 100).toFixed(2)} (Sola reference ${t.refNum}): NOT voided, because ${someoneElse ? "another caller was paying by phone at the same time" : (c?.wrong.length ?? 0) > 1 ? "more than one such charge was found" : "it does not carry this caller's phone number (it may be a charge typed in Sola by staff)"}. Please check it in Sola`);
      continue;
    }
    const v = await autoSolaVoid(t.refNum, deps.fetcher, orderId);
    voids.push(`$${(t.amountCents / 100).toFixed(2)} (Sola reference ${t.refNum}): ${v.ok ? "voided" : `could NOT be voided (${v.error}), please void or refund it in Sola`}`);
  }
  if (voids.length) await mail(`Hup Up Attractions: wrong phone payment amount, order #${num}`, `A caller paying order #${num} by phone was charged an amount that is not the order total ($${(dueCents / 100).toFixed(2)}).\n\n${voids.join("\n")}\n\nThat charge does not count as payment.`);
  if (c?.kind === "paid" && c.paid) {
    await db.update(schema.phonepayAttempts).set({ result: "paid" }).where(eq(schema.phonepayAttempts.id, attemptId));
    await finishAttempt(attemptId, { matched: true, solaRef: c.paid.refNum, last4: c.paid.last4, cardType: c.paid.cardType, note: `${voids.length || reachedBack.length ? "Paid; a second charge was voided" : "Paid"}${c.paid.invoice ? ` (Sola Invoice field: ${c.paid.invoice})` : ""}` });
    const waited = await waitingDayIds(orderId);
    const counted = await markGroupPaid(orderId, c.paid.amountCents, PHONEPAY_METHOD, c.paid.refNum);
    await recordPaymentResult(ids, "approved", c.paid.last4, c.paid.refNum, c.paid.at, c.paid.cardType);
    if (newlyCounted(counted)) await (await import("@/lib/paid-after-cutoff")).flagPhonePaidAfterCutoff(waited, c.paid.amountCents, c.paid.refNum, c.paid.at); // Q19
    // Q24: quiet = a charge found by the 1-hour check after the hold was released: no customer message (Owner emailed)
    if (newlyCounted(counted) && !deps.quiet) await paymentReceivedNotices(orderId, c.paid.amountCents);
    // Phone Line item 3 (Dec 1, 2026): voiding earlier unclear charges (a Sola report and voids) waits only for the time
    // left before Twilio's 15 seconds; whatever is still running finishes after our answer (never lost, never a dropped call)
    const job = voidUnclearAfterPaid(orderId, c.paid.refNum, mail, deps.fetcher).catch((e) => console.error("[void after paid]", (e as Error).message));
    const left = Math.max(500, paymentTiming("payAnswerBudgetMs") - (Date.now() - checkStart));
    let done = false;
    await Promise.race([job.then(() => (done = true)), new Promise((r) => setTimeout(r, left))]);
    if (!done) {
      const { runLater } = await import("@/lib/speech-to-text");
      runLater(() => job);
    }
    return { result: "paid" };
  }
  // Hark's payment check (Nov 28, 2026, suspicion 1): the watcher saw an approved charge of this amount in Sola while
  // the call to Sola was up, but this check did not find it (a charge a little earlier than its window, or Sola's report
  // lagging). Never "declined" and never straight back to Sola (a second charge): the same box 147 path as an unclear
  // charge, and the Owner is emailed to look in Sola.
  if (attempt?.solaSeen === "approved") {
    await db.update(schema.phonepayAttempts).set({ result: "unclear" }).where(eq(schema.phonepayAttempts.id, attemptId));
    await finishAttempt(attemptId, { matched: false, note: "Payment could not be confirmed (box 147): the watcher saw an approved charge that the payment check did not find" });
    if (news("unclear")) await mail(
      `Hup Up Attractions: phone payment could not be confirmed, order #${num}`,
      `A caller paying order #${num} ($${(dueCents / 100).toFixed(2)}) by phone: while the call to Sola was up, Sola's record showed an approved charge of this amount, but the payment check after the call did not find it${failed ? ` (Sola could not be checked: ${failed})` : ""}.\n\nNothing was marked paid. The caller was asked to try again. Please look in Sola for this charge and void or refund it if the caller is charged again.`,
    );
    return { result: "unclear" };
  }
  // suspicion 1, part C: the last look at Sola failed (an earlier look found nothing yet): "could not be checked", never
  // "declined" (the charge may have gone through after that earlier look)
  const result = failed && (!c || c.kind === "none") ? "check_failed" : c?.kind === "wrong_amount" ? "wrong_amount" : "none";
  // Wait for Sola (Off by default): while the caller waits with music, "nothing found yet" is not written down as a
  // decline (no declined mark, no declines count); the try stays open and the last look of the wait records it as today
  if (deps.holdDecline && result === "none" && !voids.length) return { result: "none", held: true };
  const label = result === "check_failed" ? `Sola could not be checked (${failed})` : result === "wrong_amount" ? "Wrong amount, voided" : "No charge";
  await db.update(schema.phonepayAttempts).set({ result: result === "wrong_amount" ? (voids.every((v) => v.includes(": voided")) ? "wrong_amount_voided" : "wrong_amount_not_voided") : result === "check_failed" ? "check_failed" : "declined" }).where(eq(schema.phonepayAttempts.id, attemptId));
  await finishAttempt(attemptId, { matched: false, note: label });
  // Hark's 2nd phone check, A1: "Sola could not be checked" is never recorded as declined on the order
  if (result !== "check_failed") await recordPaymentResult(ids, "declined", null, null);
  // Payments deep check Dec 2 item 7: the declines-per-day limit (Admin phonePayDeclinesPerDay), enforced only with the
  // Owner's switch phonePayDeclinesBlockOn (Off = today: never enforced); a blocked number is offered the payment link
  if (result !== "check_failed" && !deps.recheck && attempt?.callerPhone) {
    const st7 = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
    if (st7.phonePayDeclinesBlockOn === true || st7.phonePayDeclinesBlockOn === "true") {
      const w = await import("@/lib/phonepay-watch");
      await w.blockIfTooManyDeclines(attempt.callerPhone, w.phonePayLimits(st7 as never).declinesPerDay, `order #${num}`).catch((e) => console.error("[declines block]", (e as Error).message));
    }
  }
  if (result === "check_failed" && news("check_failed") && (await (await import("@/lib/phonepay-safety")).failEmailOnNow("checkFailed"))) await mail(`Hup Up Attractions: phone payment could not be checked, order #${num}`, `A caller tried to pay order #${num} ($${(dueCents / 100).toFixed(2)}) by phone, but Sola could not be checked (${failed}). Please look in Sola before the caller tries again.`);
  return { result };
}

/**
 * Box 147 follow-up (Abraham, Nov 18, 2026): once a later try for the same order goes through, the charges set aside
 * as unclear on earlier tries are voided if Sola shows them approved, and the Owner gets an email.
 */
/**
 * Decision D30 (Abraham, Nov 29, 2026, 3:03 PM): once the customer pays by the link (also when the items were taken
 * meanwhile and the order is refunded or moved: Needs attention), every phone card charge of this order that could not
 * be confirmed is voided in Sola, so the customer is never charged twice. That is each try kept as unclear (its charges
 * set aside), and each try Sola could not check or the watcher saw approved without a match: there, a charge of the try's
 * amount in the try's own time that carries the caller's number, or that no other caller could have made (never
 * another order's payment, never the link's own charge). Each void is written on the order (status history) and in the
 * audit log; a void that fails, or Sola that cannot be checked, alerts the Owner by email.
 */
/**
 * Sola word listener (Abraham, Dec 3, 2026, 7:58 PM ET; switch solaWordsOn, Off): Sola said approved and read the
 * reference number, but its report does not show the charge yet. The try is recorded as paid with the heard number
 * (the caller hears today's approved line); the safety check (sola-words runHeardChecks) matches it against Sola's
 * report and emails the Owner when it does not match. Nothing is voided here (unlike a paid try found in the report,
 * earlier unclear charges are left for the Owner, as the heard number is not yet confirmed).
 */
export async function recordHeardApproval(orderId: number, attemptId: number, ref: string): Promise<boolean> {
  const { getPaymentGroup, markGroupPaid } = await import("@/lib/orders");
  const { recordPaymentResult, paymentReceivedNotices } = await import("@/lib/payment-result");
  const claimed = await db
    .update(schema.phonepayAttempts)
    .set({ result: "paid" })
    .where(and(eq(schema.phonepayAttempts.id, attemptId), isNull(schema.phonepayAttempts.result)))
    .returning({ amountCents: schema.phonepayAttempts.amountCents });
  if (!claimed.length) return false;
  const cents = claimed[0].amountCents;
  await finishAttempt(attemptId, { matched: true, solaRef: ref, note: `Paid on Sola's spoken approval (reference number heard: ${ref}); waiting for Sola's report to match` });
  const group = await getPaymentGroup(orderId);
  const ids = group?.orders.map((d) => d.order.id) ?? [orderId];
  const waited = await waitingDayIds(orderId);
  const counted = await markGroupPaid(orderId, cents, PHONEPAY_METHOD, ref);
  const at = new Date();
  await recordPaymentResult(ids, "approved", null, ref, at, null);
  if (newlyCounted(counted)) await (await import("@/lib/paid-after-cutoff")).flagPhonePaidAfterCutoff(waited, cents, ref, at);
  if (newlyCounted(counted)) await paymentReceivedNotices(orderId, cents);
  return true;
}

export async function voidUnclearAfterPaid(orderId: number, paidRef: string, mail: (subject: string, text: string) => Promise<void>, fetcher?: typeof fetch, opts: { voidOn?: boolean } = {}) {
  // Long list item 8 (Dec 2, 2026): after a link payment the void runs only when the Owner's switch is on
  // (linkPayVoidPhoneCharges, Off by default); Off: the same charges are found and listed for the Owner, nothing voided
  const voidOn = opts.voidOn !== false;
  const tries = (await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.orderId, orderId))).filter(
    // Hotline deep check B item 10 (Dec 1, 2026): a declined try too (Sola approved it late after it was recorded
    // declined, then the next try was paid: that late charge is voided, never a double charge)
    (a) => a.unclearRefs || ["unclear", "check_failed", "check_failed_seen", "declined"].includes(a.result ?? "") || ((a.solaSeen === "approved" || a.solaSeen === "silence") && a.result !== "paid"),
  );
  if (!tries.length) return;
  const since = new Date(Math.min(...tries.map((a) => a.startedAt.getTime())) - 60_000);
  const approved = await solaApprovedBetween(since, new Date(Date.now() + 60_000), fetcher).catch(() => null);
  const used = await usedSolaRefs(approved ? approved.map((t) => t.refNum) : undefined);
  // Deep check Nov 29 14:58 V26: two callers paying the same amount at the same moment both get the same unclear
  // charges; a charge still unclear on another unpaid order may be that caller's own payment, so it is left alone
  // (their own check sorts it out when they pay) instead of voiding another customer's real charge
  const others = (await db.select({ orderId: schema.phonepayAttempts.orderId, unclearRefs: schema.phonepayAttempts.unclearRefs }).from(schema.phonepayAttempts).where(and(ne(schema.phonepayAttempts.orderId, orderId), isNotNull(schema.phonepayAttempts.unclearRefs), gte(schema.phonepayAttempts.startedAt, new Date(Date.now() - paymentTiming("payTryLookbackHours") * 3600_000)))));
  const otherOrder = new Map<string, number>();
  for (const a of others) for (const r of (a.unclearRefs ?? "").split(",").filter(Boolean)) if (a.orderId) otherOrder.set(r, a.orderId);
  // the charges to void: refs set aside on a try, plus the charges found in the time of a try that kept none
  const targets = new Map<string, number>(); // ref -> try id
  for (const a of tries) for (const r of (a.unclearRefs ?? "").split(",").filter(Boolean)) targets.set(r, a.id);
  // Payments deep check Dec 2 item 6: for a try recorded declined, a sale with no invoice in its time may be a walk-in
  // typed in Sola's site; with voidNoInvoiceAfterDecline off it is listed for the Owner, never voided (on = today)
  const st6 = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  const noInvoiceOnDecline = !(st6.voidNoInvoiceAfterDecline === false || st6.voidNoInvoiceAfterDecline === "false");
  const checkOnly: { ref: string; cents: number }[] = [];
  if (approved)
    for (const a of tries.filter((t) => !t.unclearRefs)) {
      const end = (a.endedAt ?? new Date(a.startedAt.getTime() + 20 * 60_000)).getTime() + 2 * 60_000;
      const phone = (a.callerPhone ?? "").replace(/\D/g, "").slice(-10);
      for (const t of approved) {
        // Deep check Nov 29 14:58 V41: only a card sale that still stands (V39-2), never a refund or a voided sale, which
        // a void would undo (cancelling another customer's refund)
        if (!t.approved || !isSaleTxn(t)) continue;
        if (t.amountCents !== a.amountCents || t.at.getTime() < a.startedAt.getTime() - 60_000 || t.at.getTime() > end || targets.has(t.refNum)) continue;
        const byPhone = Boolean(phone) && (t.invoice ?? "").replace(/\D/g, "").slice(-10) === phone;
        if (byPhone) targets.set(t.refNum, a.id);
        else if (!t.invoice && !(await otherCallPaying(a, t.at))) {
          if (a.result === "declined" && !noInvoiceOnDecline) checkOnly.push({ ref: t.refNum, cents: t.amountCents });
          else targets.set(t.refNum, a.id);
        }
      }
    }
  targets.delete(paidRef);
  const checkLines = checkOnly.filter((c) => c.ref !== paidRef && !targets.has(c.ref)).map((c) => `$${(c.cents / 100).toFixed(2)} (Sola reference ${c.ref}): a sale with no invoice in the time of a declined phone try; NOT voided (it may be another sale typed in Sola), please check it in Sola`);
  if (!targets.size && approved && !checkLines.length) return;
  const { orderNumber } = await import("@/lib/orders");
  const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId));
  const note = async (reason: string, after: Record<string, unknown>) => {
    await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: o?.status ?? null, toStatus: o?.status ?? "PENDING_PAYMENT", reason: reason.slice(0, 300) });
    await db.insert(schema.auditLog).values({ action: "phonepay.unconfirmed_void", entityType: "order", entityId: String(orderId), after });
  };
  const lines: string[] = [...checkLines];
  let failed = !approved || checkLines.length > 0;
  if (!approved) {
    lines.push("Sola could not be checked, so the phone charges that could not be confirmed were not voided: please look in Sola now.");
    await note("Unconfirmed phone charges not voided: Sola could not be checked (Owner emailed)", { paidRef, voided: false, reason: "sola_unreachable" });
  }
  for (const [ref] of targets) {
    const t = approved?.find((x) => x.refNum === ref && isSaleTxn(x)); // V41: a refund or voided sale is never voided
    if (!approved) continue;
    if (!t) lines.push(`Sola reference ${ref}: not an approved sale in Sola, nothing to void`);
    else if (used.has(ref)) lines.push(`Sola reference ${ref}: it is another order's payment, so it was left alone`);
    else if (otherOrder.has(ref)) {
      const { orderNumber } = await import("@/lib/orders");
      lines.push(`Sola reference ${ref}: also unclear on order #${orderNumber(otherOrder.get(ref)!)} (it may be that caller's payment), so it was left alone; please check it in Sola`);
    }
    else if (!voidOn) {
      const amount = `$${(t.amountCents / 100).toFixed(2)}`;
      lines.push(`${amount} (Sola reference ${ref}): NOT voided (the Owner's switch "void unconfirmed phone charges after a link payment" is off); please check it in Sola and void or refund it if the customer was charged twice`);
      failed = true;
      await note(`Unconfirmed phone charge ${amount} not voided (switch off; reference ${ref}): Owner emailed`, { ref, cents: t.amountCents, paidRef, voided: false, reason: "switch_off" });
    }
    else {
      const v = await autoSolaVoid(ref, fetcher, orderId);
      const amount = `$${(t.amountCents / 100).toFixed(2)}`;
      lines.push(`${amount} (Sola reference ${ref}): ${v.ok ? "voided" : `could NOT be voided (${v.error}), please void or refund it in Sola`}`);
      if (!v.ok) failed = true;
      await note(v.ok ? `Unconfirmed phone charge ${amount} voided in Sola (reference ${ref}); paid by the link (${paidRef})` : `Unconfirmed phone charge ${amount} could NOT be voided in Sola (reference ${ref}): Owner emailed`, { ref, cents: t.amountCents, paidRef, voided: v.ok, error: v.error });
    }
  }
  if (approved && voidOn) await db.update(schema.phonepayAttempts).set({ unclearRefs: null }).where(inArray(schema.phonepayAttempts.id, tries.map((a) => a.id)));
  await mail(
    failed ? `Hup Up Attractions: phone charge NOT voided, order #${orderNumber(orderId)}` : `Hup Up Attractions: unclear phone payment checked, order #${orderNumber(orderId)}`,
    `Order #${orderNumber(orderId)} was paid by the link (Sola reference ${paidRef}). The earlier phone charges that could not be confirmed:\n\n${lines.join("\n")}`,
  );
}

/** How many card tries this call has made for this order (the next try number is this plus 1). */
export async function triesSoFar(callSid: string, orderId: number) {
  const rows = await db.select({ id: schema.phonepayAttempts.id }).from(schema.phonepayAttempts).where(and(eq(schema.phonepayAttempts.callSid, callSid), eq(schema.phonepayAttempts.orderId, orderId)));
  return rows.length;
}

/**
 * Sola PhonePay, dialed straight from the main hotline account (Abraham, Nov 17, 2026). The old hand-off through the
 * payment subaccount's SIP domain could never work: Twilio only lets an account dial its own SIP domains (error
 * 32214), so no call ever reached the subaccount. Same digits as before (PIN, the order amount, then 1), sent only once
 * PhonePay answers. Never recorded; no PCI mode is needed on the main account because we never collect card digits:
 * the caller keys them to Sola. Star (hangupOnStar) or Sola hanging up runs the action, back in our flow.
 */
export function phonePayDirectDial(
  vr: { dial: (attrs: Record<string, unknown>) => DialTarget },
  input: { number: string; digits: string; action: string; hangupOnStar?: boolean; digitsUrl?: string | null },
) {
  const dial = vr.dial({ action: input.action, method: "POST", timeout: paymentTiming("payDialTimeoutSeconds"), timeLimit: paymentTiming("payDialTimeLimitSeconds"), answerOnBridge: true, record: "do-not-record", ...(input.hangupOnStar ? { hangupOnStar: true } : {}) });
  // Payments deep check item 18 (phonePayPinOneTimeUrl on): the PIN is not in this answer; Sola's side fetches its key
  // tones once from a short-lived signed URL when it answers (Twilio runs the Number url on the answered call)
  if (input.digitsUrl) dial.number({ url: input.digitsUrl, method: "POST" }, toE164(input.number) ?? input.number);
  else dial.number({ sendDigits: input.digits }, toE164(input.number) ?? input.number);
  return vr;
}

/**
 * Payments deep check (Dec 2, 2026) item 18: the Sola merchant PIN out of the TwiML answers Twilio keeps for the whole
 * call. With phonePayPinOneTimeUrl on, the key tones (PIN, amount, order number) come from a signed URL that works once
 * and only for a few minutes: the second fetch, a wrong signature or a late fetch gets a hang-up. Twilio still logs that
 * one answer (only on Sola's leg). Every use is in the activity log. Off (the default): the key tones are sent as today.
 */
export const ONE_TIME_DIGITS_TTL_MS = 3 * 60_000;
export type OneTimeDigitsKind = "leg" | "dial" | "custom";
const oneTimeSig = (a: number, k: string, x: number, nn: string) => createHmac("sha256", signingSecret()).update(`pin-once:${a}:${k}:${x}:${nn}`).digest("hex").slice(0, 32);
export function oneTimeDigitsParams(attemptId: number, kind: OneTimeDigitsKind, now = Date.now()) {
  const x = now + ONE_TIME_DIGITS_TTL_MS;
  const nn = randomBytes(12).toString("hex");
  return { a: attemptId, k: kind, x, nn, sg: oneTimeSig(attemptId, kind, x, nn) };
}
export function verifyOneTimeDigits(q: URLSearchParams, now = Date.now()): { attemptId: number; kind: OneTimeDigitsKind; nonce: string } | null {
  const a = Number(q.get("a"));
  const k = q.get("k") ?? "";
  const x = Number(q.get("x"));
  const nn = q.get("nn") ?? "";
  const sg = q.get("sg") ?? "";
  if (!Number.isInteger(a) || a <= 0 || !["leg", "dial", "custom"].includes(k) || !Number.isFinite(x) || x < now || !/^[0-9a-f]{24}$/.test(nn)) return null;
  const want = Buffer.from(oneTimeSig(a, k, x, nn));
  const got = Buffer.from(sg);
  return want.length === got.length && timingSafeEqual(want, got) ? { attemptId: a, kind: k as OneTimeDigitsKind, nonce: nn } : null;
}
/** The first fetch of a one-time URL claims it (one statement under a lock, so two fetches at once give one answer). */
export async function claimOneTimeDigits(v: { attemptId: number; kind: string; nonce: string }): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pin-once:${v.nonce}`}))`);
    const used = await tx.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.pin_url_used"), eq(schema.auditLog.entityId, v.nonce))).limit(1);
    if (used.length) return false;
    await tx.insert(schema.auditLog).values({ action: "payment.pin_url_used", entityType: "phonepay_attempt", entityId: v.nonce, after: { attempt: v.attemptId, kind: v.kind } });
    return true;
  });
}

/** Dial results where PhonePay never answered: the backup number is tried once on the same card try. */
export const PHONEPAY_NOT_REACHED = ["failed", "busy", "no-answer", "canceled"];

/** The payment call on the main account ends for sure (it normally already has when the Dial action runs). */
export async function endMainPayLeg(sid: string | null | undefined, waitMs = paymentTiming("payEndLegWaitMs")) {
  if (!sid) return;
  const job = (async () => {
    try {
      const { getTwilio } = await import("@/lib/twilio-client");
      const c = getTwilio();
      const leg = c ? await c.calls(sid).fetch() : null;
      if (c && leg && !["completed", "canceled", "failed", "busy", "no-answer"].includes(leg.status)) await c.calls(sid).update({ status: "completed" });
    } catch {
      /* already over */
    }
  })();
  // Payment-path audit (Dec 1, 2026): a slow Twilio never holds the caller's line (Twilio waits 15 seconds for our answer):
  // after waitMs the hang-up goes on after the reply
  let done = false;
  await Promise.race([job.then(() => (done = true)), new Promise((r) => setTimeout(r, waitMs))]);
  if (!done) {
    const { runLater } = await import("@/lib/speech-to-text");
    runLater(() => job);
  }
}
/** How long the caller's line waits for Twilio to hang up an old Sola call (the rest finishes after the reply). */
export const END_LEG_WAIT_MS = 3_000;

type DialTarget = { number: (attrs: { sendDigits?: string; url?: string; method?: string }, phone: string) => unknown };
type DialHost = { dial: (attrs: Record<string, unknown>) => DialTarget };

/**
 * In the payment subaccount: dial PhonePay and send the digits once it answers. Never recorded. With an action URL,
 * an unanswered or failed call goes on to the backup number.
 */
export function phonePayDialTwiml(vr: DialHost, phone: string, digits: string, action: string | null) {
  const dial = vr.dial({ timeout: paymentTiming("payDialTimeoutSeconds"), timeLimit: paymentTiming("payDialTimeLimitSeconds"), record: "do-not-record", ...(action ? { action, method: "POST" } : {}) });
  dial.number({ sendDigits: digits }, toE164(phone) ?? phone);
  return vr;
}


/**
 * Owner custom charge, after PhonePay hangs up: find the payment in Sola the same way. With an order number that is a
 * real order, a found payment is recorded on that order ("Phone, custom charge (owner)"). Without one, it is only
 * logged on the attempt. No card data, ever.
 */
/**
 * Owner custom charge without our amount (Abraham, Nov 24, 2026): the one approved Sola charge made during this call
 * to Sola (from the dial to the caller's return) is the match. More than one in that time = not certain (no match).
 */
export function pickWindowMatch(
  txns: SolaTxn[],
  want: { from: Date; to: Date; phone?: string | null; othersPaying?: boolean },
  alreadyUsed: Set<string> = new Set(),
): { match: SolaTxn | null; reason: "found" | "not_found" | "ambiguous" } {
  // Extra check HS3 (Nov 27, 2026): only phone (PhonePay) charges, never a website link payment; a charge carrying the
  // calling number in Sola's Invoice field wins; and while another caller is paying by phone at the same time, a charge
  // without the calling number is not certain (it could be that customer's payment, who would then be told "did not go
  // through" and pay twice)
  let inWindow = txns.filter((t) => t.approved && isSaleTxn(t) /* deep check Nov 30 W */ && t.refNum && !alreadyUsed.has(t.refNum) && isPhonePayInvoice(t.invoice) && t.at >= new Date(want.from.getTime() - 60_000) && t.at <= new Date(want.to.getTime() + 120_000));
  const phone = (want.phone ?? "").replace(/\D/g, "").slice(-10);
  const inv = (t: SolaTxn) => (t.invoice ?? "").replace(/\D/g, "").slice(-10);
  if (phone && inWindow.some((t) => inv(t) === phone)) inWindow = inWindow.filter((t) => inv(t) === phone);
  else if (want.othersPaying && inWindow.length) return { match: null, reason: "ambiguous" };
  if (inWindow.length === 1) return { match: inWindow[0], reason: "found" };
  return { match: null, reason: inWindow.length ? "ambiguous" : "not_found" };
}

/** Another call's card try overlapping this one (a customer paying by phone at the same time): extra check HS3. */
export async function otherCallPaying(attempt: { id: number; callSid: string; startedAt: Date } | undefined, now: Date): Promise<boolean> {
  if (!attempt) return false;
  const { ne, lte, or } = await import("drizzle-orm");
  const rows = await db
    .select({ id: schema.phonepayAttempts.id })
    .from(schema.phonepayAttempts)
    .where(
      and(
        ne(schema.phonepayAttempts.callSid, attempt.callSid),
        lte(schema.phonepayAttempts.startedAt, new Date(now.getTime() + 60_000)),
        gte(schema.phonepayAttempts.startedAt, new Date(attempt.startedAt.getTime() - 15 * 60_000)),
        // still going, or ended after this call's try started (a try that finished before has had its charge settled)
        or(isNull(schema.phonepayAttempts.endedAt), gte(schema.phonepayAttempts.endedAt, attempt.startedAt)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** cents = null: no amount entered on our line, the charge is matched by the time of the call to Sola (pickWindowMatch). */
export async function matchCustomCharge(attemptId: number, cents: number | null, orderId: number | null, deps: { fetcher?: typeof fetch; waitMs?: number; now?: () => Date; madeBy?: string; budgetMs?: number; onLater?: (r: { found: boolean; reason: string; orderId?: number | null }) => Promise<void> } = {}): Promise<{ found: boolean; reason: string; orderId?: number | null; later?: boolean }> {
  const { orderNumber, markGroupPaid } = await import("@/lib/orders");
  const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  const from = attempt?.startedAt ?? new Date(Date.now() - 15 * 60_000);
  const num = orderId ? orderNumber(orderId) : "";
  let reason = "not_found";
  let found: SolaTxn | null = null;
  // Payments deep check Dec 2 item 4: during the call (budgetMs) the looks stay inside Twilio's 15 seconds, like a
  // customer's card try (CHECK_BUDGET_MS); not found in time = finished after the reply (runLater), Owner emailed
  const start = Date.now();
  const budget = deps.budgetMs;
  for (let i = 0; i < 3 && !found; i++) {
    const left = budget ? budget - (Date.now() - start) : Infinity;
    if (i && budget && left < 2_500) break;
    if (i) await new Promise((r) => setTimeout(r, budget ? Math.min(deps.waitMs ?? 2000, Math.max(0, left - 2_000)) : (deps.waitMs ?? 3000)));
    try {
      const now = deps.now?.() ?? new Date();
      const lookMs = budget ? Math.max(1_500, Math.min(5_000, budget - (Date.now() - start))) : 5_000;
      const txns = await solaApprovedBetween(new Date(from.getTime() - 60_000), now, deps.fetcher, process.env, lookMs);
      const r = cents === null ? pickWindowMatch(txns, { from, to: now, phone: attempt?.callerPhone, othersPaying: await otherCallPaying(attempt, now) }, await usedSolaRefs(txns.map((t) => t.refNum))) : pickMatch(txns, { amountCents: cents, orderNumber: num || "none", from, to: now }, await usedSolaRefs(txns.map((t) => t.refNum)));
      reason = r.reason;
      found = r.match;
    } catch (e) {
      reason = `lookup_failed: ${(e as Error).message}`.slice(0, 200);
    }
  }
  if (!found && budget) {
    // not found inside the call's time: the full check (3 looks, no time limit) runs after the reply
    const rest = { fetcher: deps.fetcher, waitMs: deps.waitMs, now: deps.now, madeBy: deps.madeBy };
    const job = matchCustomCharge(attemptId, cents, orderId, rest)
      .then((r) => deps.onLater?.(r))
      .catch((e) => console.error("[custom charge later]", (e as Error).message));
    const { runLater } = await import("@/lib/speech-to-text");
    runLater(() => job);
    return { found: false, reason, later: true };
  }
  if (!found) {
    await finishAttempt(attemptId, { matched: false, note: reason });
    return { found: false, reason };
  }
  // No order number (Abraham, Nov 14, 2026): a new order is made for this payment, every detail left empty, marked as
  // made on the hotline by the Owner or the Secretary with the phone number used
  if (!orderId) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: today, pickupDate: today, subtotalCents: found.amountCents, totalCents: found.amountCents, notes: `Custom charge made on the hotline by ${deps.madeBy ?? "the Owner"}. Fill in the customer and rental details.` })
      .returning({ id: schema.orders.id });
    orderId = o.id;
    await db.update(schema.phonepayAttempts).set({ orderId }).where(eq(schema.phonepayAttempts.id, attemptId));
  }
  if (cents === null) await db.update(schema.phonepayAttempts).set({ amountCents: found.amountCents }).where(eq(schema.phonepayAttempts.id, attemptId));
  await finishAttempt(attemptId, { matched: true, solaRef: found.refNum, last4: found.last4, cardType: found.cardType, note: "Paid" });
  if (orderId) {
    await markGroupPaid(orderId, found.amountCents, PHONEPAY_CUSTOM_METHOD, found.refNum);
    const { recordPaymentResult } = await import("@/lib/payment-result");
    await recordPaymentResult([orderId], "approved", found.last4, found.refNum, found.at, found.cardType);
  }
  return { found: true, reason: "found", orderId };
}

/** Who made a custom charge on the hotline: "the Owner from (845) 777-7585" or "Secretary Sara from (845) 555-0123". */
export async function customChargeMadeBy(fromNumber: string | null | undefined, env: Record<string, string | undefined> = process.env): Promise<string> {
  const { formatPhone } = await import("@/lib/phone");
  const phone = toE164(fromNumber);
  const shown = phone ? formatPhone(phone) : "a withheld number";
  if (phone && phone === toE164(env.ADMIN_PHONE)) return `the Owner from ${shown}`;
  if (phone) {
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.phone, phone)).limit(1);
    if (u) return `${u.role === "owner" ? "the Owner" : u.role === "secretary" ? "the Secretary" : "staff member"} ${u.name} from ${shown}`;
  }
  return `staff from ${shown}`;
}

/**
 * Music while connecting to the payment line (Abraham, Nov 17, 2026, items 4 and 10): the caller waits in a private
 * queue with the Owner's music, while a separate call to Sola PhonePay enters the merchant code and the amount; then
 * that call joins the caller, so the caller never hears the key tones. Same cost as before (one call to Sola).
 * Returns false when the call to Sola could not be started (the caller then gets the direct way, as before).
 */
export const payQueueName = (callerSid: string) => `pay-${callerSid}`;
export async function startPayLegWithMusic(input: { callerSid: string; number: string; attemptId: number; baseUrl: string; redial?: boolean; waitMs?: number }): Promise<boolean> {
  try {
    // A second call right after the first one can be dropped by Sola (Nov 23, 2026): a short wait first
    if (input.waitMs) await new Promise((r) => setTimeout(r, input.waitMs));
    const { getTwilio } = await import("@/lib/twilio-client");
    const c = getTwilio();
    const from = process.env.TWILIO_PHONE_NUMBER;
    if (!c || !from) return false;
    if ((await import("@/lib/preview-write-guard")).previewRefuses("outgoing PhonePay call")) return false; // WF-4
    const leg = await c.calls.create({
      to: toE164(input.number) ?? input.number,
      from,
      url: `${input.baseUrl}/api/voice/pay-leg?a=${input.attemptId}`,
      method: "POST",
      statusCallback: `${input.baseUrl}/api/voice/pay-leg-status?a=${input.attemptId}${input.redial ? "&r=1" : ""}`,
      statusCallbackMethod: "POST",
      statusCallbackEvent: ["completed"],
      timeout: paymentTiming("payDialTimeoutSeconds"),
      timeLimit: paymentTiming("payDialTimeLimitSeconds"),
    });
    await db.update(schema.phonepayAttempts).set({ payLegSid: leg.sid }).where(eq(schema.phonepayAttempts.id, input.attemptId));
    return true;
  } catch (e) {
    console.error("payment line call could not start", e);
    return false;
  }
}

/**
 * Card payment not confirmed (Abraham y, Nov 29, 2026, 12:01 AM ET): before a payment link takes money, Sola is checked
 * again for a phone card try of these orders that could not be confirmed (unclear, Sola could not be checked, the
 * or the silence check) in the last 48 hours. A charge found is counted (the order shows as
 * paid and the link takes nothing), so nobody pays twice. Returns true when something was found and counted.
 */
export async function recheckUnconfirmedPhoneTries(orderIds: number[], deps: { fetcher?: typeof fetch; waitMs?: number; now?: () => Date; alsoTryIds?: number[]; onlyTryIds?: number[] } = {}): Promise<boolean> {
  if (!orderIds.length) return false;
  const rows = await db
    .select()
    .from(schema.phonepayAttempts)
    .where(and(inArray(schema.phonepayAttempts.orderId, orderIds), gte(schema.phonepayAttempts.startedAt, new Date(Date.now() - paymentTiming("payTryLookbackHours") * 3600_000))));
  // Hotline deep check B item 10 / Abraham Dec 1: before every new card try the previous try is looked at again too
  // (alsoTryIds), whatever it was recorded as, so a late approval is found (paid) instead of charging the card again
  const also = new Set(deps.alsoTryIds ?? []);
  // onlyTryIds (Dec 1, 2026 audit): just those tries (before a new card try on the call: one check, so the caller hears
  // the next step well within Twilio's 15 seconds; the new try's own check still looks back over unclear tries)
  const only = deps.onlyTryIds ? new Set(deps.onlyTryIds) : null;
  const open = rows.filter((a) => a.orderId && a.result !== "paid" && a.result !== "not_connected" && (only ? only.has(a.id) : also.has(a.id) || a.result === "unclear" || a.result === "check_failed" || (a.solaSeen === "silence" && a.result !== "paid")));
  let found = false;
  for (const a of open) {
    try {
      // Deep check Nov 29 08:58 D1: the try's own window ends when the try ended (plus 2 minutes, as during the call),
      // never at the moment the link is opened: a charge keyed in Sola hours later (a walk-in, another customer) is
      // never voided as this try's "wrong amount" or counted as this order's payment
      const end = (a.endedAt ?? new Date(a.startedAt.getTime() + 20 * 60_000)).getTime() + 2 * 60_000;
      const tryEnd = new Date(Math.min(end, (deps.now?.() ?? new Date()).getTime()));
      const r = await checkPhonePayTry(a.orderId!, a.id, a.amountCents, { fetcher: deps.fetcher, waitMs: deps.waitMs ?? 0, now: () => tryEnd, recheck: true });
      if (r.result === "paid") found = true;
    } catch (e) {
      console.error("[recheck unconfirmed phone try]", (e as Error).message);
    }
  }
  return found;
}

/**
 * Hotline deep check B item 9 (Dec 1, 2026): a phone card try nobody checked (the caller hung up on Sola's line, the
 * call ended before our line took the result back) is checked in Sola's report: a charge found is recorded (paid), so
 * an approved payment is never lost and its order never released unpaid. Used when the call ends (this call's tries),
 * before a hold is released (those orders' tries) and by the 5-minute job (tries open for 20 minutes or more).
 * Returns the orders found paid. Never throws.
 */
export async function checkOpenPhoneTries(where: { callSid?: string; orderIds?: number[]; olderThanMin?: number }, deps: { fetcher?: typeof fetch; now?: () => Date } = {}): Promise<number[]> {
  const paid: number[] = [];
  try {
    const now = deps.now?.() ?? new Date();
    const rows = await db
      .select()
      .from(schema.phonepayAttempts)
      .where(
        and(
          isNull(schema.phonepayAttempts.result),
          isNotNull(schema.phonepayAttempts.orderId),
          gte(schema.phonepayAttempts.startedAt, new Date(now.getTime() - paymentTiming("payTryLookbackHours") * 3600_000)),
          where.callSid ? eq(schema.phonepayAttempts.callSid, where.callSid) : undefined,
          where.orderIds?.length ? inArray(schema.phonepayAttempts.orderId, where.orderIds) : undefined,
        ),
      );
    const due = rows.filter((a) => !where.olderThanMin || now.getTime() - a.startedAt.getTime() >= where.olderThanMin * 60_000);
    for (const a of due) {
      try {
        const end = (a.endedAt ?? new Date(a.startedAt.getTime() + 20 * 60_000)).getTime() + 2 * 60_000;
        const r = await checkPhonePayTry(a.orderId!, a.id, a.amountCents, { fetcher: deps.fetcher, waitMs: 0, now: () => new Date(Math.min(end, now.getTime())), recheck: true });
        await db.update(schema.phonepayAttempts).set({ endedAt: a.endedAt ?? new Date() }).where(eq(schema.phonepayAttempts.id, a.id));
        if (r.result === "paid") paid.push(a.orderId!);
      } catch (e) {
        console.error("[open phone try check]", (e as Error).message);
      }
    }
  } catch (e) {
    console.error("[open phone try check]", (e as Error).message);
  }
  return paid;
}
