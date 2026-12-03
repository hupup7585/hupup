import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments decisions Y42-Y50: the alternatives Abraham listed, each an Admin option that starts Off (or at today's
 * choice). With every option at its default nothing here changes what happens today. Anything that moves or shows money
 * is the Owner's only and is written to the activity log. No card is ever charged, refunded or voided here.
 */
type S = Record<string, unknown>;
const isOn = (v: unknown) => v === true || v === "true";
/** a switch that is on unless it was turned off (default On) */
const notOff = (v: unknown) => !(v === false || v === "false");
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/* ---------------------------------------------------------------- Y42 Charge card now */

/** Y42 "Owner only": Off (today) = whoever has Money and charges; On = the Owner only. */
export function chargeCardNowRoleOk(s: S, role: string): boolean {
  return !isOn(s.chargeCardOwnerOnly) || role === "owner";
}

/** Y42 "any amount": only with the switch On and only for the Owner. */
export function chargeAnyAmountAllowed(s: S, role: string): boolean {
  return isOn(s.chargeCardAnyAmountOn) && role === "owner";
}

/**
 * The amount check of Charge card now. Today: more than $0 and never more than the balance due. With "any amount" on,
 * the Owner may go over the balance (or charge an order with nothing due) once the amount is typed a second time.
 */
export function chargeAmountCheck(o: { cents: number; due: number; anyAmount: boolean; confirm?: string | null; parse: (v: string) => number | null }): { ok: true; over: boolean } | { ok: false; message: string } {
  if (o.cents > o.due) {
    if (!o.anyAmount) return { ok: false, message: `The amount can't be more than the balance due ($${(o.due / 100).toFixed(2)}).` };
    const again = o.confirm == null ? null : o.parse(String(o.confirm));
    if (again !== o.cents) return { ok: false, message: `This is more than the balance due (${usd(Math.max(0, o.due))}). Type the amount ${usd(o.cents)} again in the confirm box to charge it.` };
    return { ok: true, over: true };
  }
  return { ok: true, over: false };
}

/* ---------------------------------------------------------------- Y47 Setup per path */

export type SetupPath = "admin" | "website" | "phone";
const SETUP_KEY: Record<SetupPath, string> = { admin: "setupAdminOn", website: "setupWebsiteOn", phone: "setupPhoneOn" };
/** Y47: Setup is offered on this path (each On by default, as today). */
export function setupPathOn(s: S, path: SetupPath): boolean {
  return notOff(s[SETUP_KEY[path]]);
}
export async function setupOfferedOn(path: SetupPath): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return setupPathOn((await getSettings()) as unknown as S, path);
}

/* ---------------------------------------------------------------- Y49 / Y50 invoices */

/** Y50: the Paid or Unpaid badge (On by default, as today). */
export function invoiceBadgeShown(s: S): boolean {
  return notOff(s.invoiceBadgeOn);
}

/** Y49: the credit note line's words, or "" (today) unless the style is creditNote AND the draft words are filled in. */
export function creditNoteWords(s: S): string {
  if (String(s.invoiceAfterChangeStyle ?? "today") !== "creditNote") return "";
  return String(s.invoiceCreditNoteWords ?? "").trim();
}

/** The invoice options for InvoiceDocument (one read of the settings). */
export async function invoiceViewOptions(): Promise<{ badge: boolean; creditNoteWords: string }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as S;
  return { badge: invoiceBadgeShown(s), creditNoteWords: creditNoteWords(s) };
}

/* ---------------------------------------------------------------- Y48 Secretary sends invoices */

export function secretaryMaySendInvoices(s: S, role: string): boolean {
  return role === "secretary" && isOn(s.officeSendsInvoices);
}

/* ---------------------------------------------------------------- Y45 change of payment method */

/** Y45: Owner and Secretary (today's decision); "Owner only" when the switch is on. Delivery never. */
export function payMethodChangeAllowed(s: S, role: string): boolean {
  // Standing rule 2 (anything new starts Off): the panel itself waits for the Admin switch payMethodChangeOn
  if (!isOn(s.payMethodChangeOn)) return false;
  if (role === "owner") return true;
  return role === "secretary" && !isOn(s.payMethodChangeOwnerOnly);
}

export const CHANGE_METHODS = ["cash", "check", "zelle", "sola", "other"] as const;

/** Changes only the recorded way of paying on the order (no money moves); logged with the old and new way. */
export async function changePaymentMethod(orderId: number, method: string, reason: string, by: { userId: number | null; name: string; role: string }): Promise<{ ok: boolean; message: string }> {
  if (!(CHANGE_METHODS as readonly string[]).includes(method)) return { ok: false, message: "Choose how it was paid from the list." };
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the payment method is being changed." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found" };
  if (o.paidCents <= 0) return { ok: false, message: "Nothing is recorded as paid on this order yet." };
  if (o.paymentMethod === method) return { ok: false, message: "That is already the recorded payment method." };
  await db.update(schema.orders).set({ paymentMethod: method, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.payment_method_changed", entityType: "order", entityId: String(orderId), before: { paymentMethod: o.paymentMethod }, after: { paymentMethod: method, reason: why, by: by.name, role: by.role } });
  return { ok: true, message: "Payment method changed. No money was charged or refunded." };
}

/* ---------------------------------------------------------------- Y43 store credit */

export function storeCreditAllowed(s: S, role: string): boolean {
  return isOn(s.storeCreditOn) && role === "owner";
}

type Row = { id: number; after: unknown; createdAt: Date };
const afterOf = (r: Row) => (r.after ?? {}) as Record<string, unknown>;

/** Store credits recorded from one order. */
export async function orderStoreCredits(orderId: number) {
  const rows = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.store_credit"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))) as Row[];
  return rows.map((r) => ({ id: r.id, cents: Number(afterOf(r).cents) || 0, reason: String(afterOf(r).reason ?? ""), by: String(afterOf(r).by ?? ""), at: r.createdAt }));
}

/** The customer's store credit: every credit recorded for them (using it on a later order is done by hand). */
export async function customerStoreCreditCents(customerId: number): Promise<number> {
  const rows = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "customer.store_credit"), eq(schema.auditLog.entityType, "customer"), eq(schema.auditLog.entityId, String(customerId))))) as Row[];
  return rows.reduce((n, r) => n + (Number(afterOf(r).cents) || 0), 0);
}

/**
 * Y43: a store credit for the customer instead of a refund. Never touches the card and never changes what was paid on the
 * order: it is kept on the customer (activity log) and shown on the order. At most what was paid on the order, less any
 * credit already given from it.
 */
export async function giveStoreCredit(orderId: number, cents: number, reason: string, by: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the store credit is given." };
  if (!Number.isInteger(cents) || cents <= 0) return { ok: false, message: "Enter an amount more than $0.00." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found" };
  if (!o.customerId) return { ok: false, message: "This order has no customer to give the credit to." };
  const given = (await orderStoreCredits(orderId)).reduce((n, c) => n + c.cents, 0);
  const room = o.paidCents - given;
  if (cents > room) return { ok: false, message: `The store credit can't be more than what was paid on this order and not credited yet (${usd(Math.max(0, room))}).` };
  const after = { cents, orderId, reason: why, by: by.name };
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "customer.store_credit", entityType: "customer", entityId: String(o.customerId), after });
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.store_credit", entityType: "order", entityId: String(orderId), after: { ...after, customerId: o.customerId } });
  return { ok: true, message: `Store credit of ${usd(cents)} recorded for the customer. No card was charged or refunded.` };
}

/* ---------------------------------------------------------------- Y46 correction with the Owner's approval */

export function secretaryMayAskCorrection(s: S, role: string): boolean {
  return role === "secretary" && isOn(s.correctPaymentAskOwner);
}

/** A Secretary's correction is only saved as a request: nothing on the order changes until the Owner approves it. */
export async function requestCorrection(orderId: number, cents: number, reason: string, by: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the amount is being corrected." };
  if (!Number.isInteger(cents) || cents < 0) return { ok: false, message: "Enter the right amount paid (0 or more)." };
  const [o] = await db.select({ paidCents: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found" };
  if (o.paidCents === cents) return { ok: false, message: `The amount paid is already ${usd(cents)}.` };
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.payment_correct_request", entityType: "order", entityId: String(orderId), before: { paidCents: o.paidCents }, after: { cents, reason: why, by: by.name } });
  return { ok: true, message: `Sent to the Owner: paid ${usd(cents)} instead of ${usd(o.paidCents)}. Nothing changes until the Owner approves it.` };
}

export async function pendingCorrections(orderId: number) {
  const mine = and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)));
  const asks = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_correct_request"), mine))) as Row[];
  const done = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_correct_decided"), mine))) as Row[];
  const closed = new Set(done.map((d) => Number(afterOf(d).requestId)));
  return asks.filter((a) => !closed.has(a.id)).map((a) => ({ id: a.id, cents: Number(afterOf(a).cents) || 0, reason: String(afterOf(a).reason ?? ""), by: String(afterOf(a).by ?? ""), at: a.createdAt }));
}

/** The Owner approves (the correction is made, as the Owner's own Correct) or declines (nothing changes). */
export async function decideCorrection(orderId: number, requestId: number, approve: boolean, owner: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const ask = (await pendingCorrections(orderId)).find((a) => a.id === requestId);
  if (!ask) return { ok: false, message: "This request was already answered." };
  if (approve) {
    const { correctPaidAmount } = await import("@/lib/payment-correct");
    const r = await correctPaidAmount(orderId, ask.cents, `${ask.reason} (asked by ${ask.by || "the Secretary"}, approved by ${owner.name})`, owner);
    if (!r.ok) return r;
    await db.insert(schema.auditLog).values({ userId: owner.userId, action: "order.payment_correct_decided", entityType: "order", entityId: String(orderId), after: { requestId, decision: "approved", by: owner.name } });
    return r;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "order.payment_correct_decided", entityType: "order", entityId: String(orderId), after: { requestId, decision: "declined", by: owner.name } });
  return { ok: true, message: "Declined. Nothing was changed." };
}
