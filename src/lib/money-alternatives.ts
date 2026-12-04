import { and, eq, sql } from "drizzle-orm";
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

/** The invoice options for InvoiceDocument (one read of the settings). With `forDoc`, also the document view options of
 * src/lib/doc-view.ts (A418 A435 A436 A439 A440 A442 A443 A444; every switch Off = nothing added, as today). */
export async function invoiceViewOptions(forDoc?: { d: Parameters<typeof import("@/lib/doc-view").docViewFor>[0]; customer: boolean }): Promise<{ badge: boolean; creditNoteWords: string } & import("@/lib/doc-view").DocView> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as S;
  const extra = forDoc ? await (await import("@/lib/doc-view")).docViewFor(forDoc.d, s, forDoc.customer) : {};
  return { badge: invoiceBadgeShown(s), creditNoteWords: creditNoteWords(s), ...extra };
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

// "bank" is offered only when Record a Payment offers it (Admin switch offlineBankTransferOn, Off = today)
export const CHANGE_METHODS = ["cash", "check", "zelle", "sola", "bank", "other"] as const;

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

type Row = { id: number; after: unknown; before?: unknown; createdAt: Date };
const afterOf = (r: Row) => (r.after ?? {}) as Record<string, unknown>;

/* ---------------------------------------------------------------- Y46 correction with the Owner's approval */

export function secretaryMayAskCorrection(s: S, role: string): boolean {
  return role === "secretary" && isOn(s.correctPaymentAskOwner);
}

/** A Secretary's correction is only saved as a request: nothing on the order changes until the Owner approves it. */
export async function requestCorrection(orderId: number, cents: number, reason: string, by: { userId: number | null; name: string }, shownPaidCents?: number): Promise<{ ok: boolean; message: string }> {
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the amount is being corrected." };
  if (!Number.isInteger(cents) || cents < 0) return { ok: false, message: "Enter the right amount paid (0 or more)." };
  const [o] = await db.select({ paidCents: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found" };
  // Payments audit (Dec 3, 2026): a payment that came in since the page was opened is not hidden by the request
  if (shownPaidCents !== undefined && o.paidCents !== shownPaidCents)
    return { ok: false, message: `Not sent: the amount paid is now ${usd(o.paidCents)}, not the ${usd(shownPaidCents)} shown when the page was opened. Reload the page and check the amount.` };
  if (o.paidCents === cents) return { ok: false, message: `The amount paid is already ${usd(cents)}.` };
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.payment_correct_request", entityType: "order", entityId: String(orderId), before: { paidCents: o.paidCents }, after: { cents, reason: why, by: by.name } });
  return { ok: true, message: `Sent to the Owner: paid ${usd(cents)} instead of ${usd(o.paidCents)}. Nothing changes until the Owner approves it.` };
}

export async function pendingCorrections(orderId: number) {
  const mine = and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)));
  const asks = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_correct_request"), mine))) as Row[];
  const done = (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.payment_correct_decided"), mine))) as Row[];
  const closed = new Set(done.map((d) => Number(afterOf(d).requestId)));
  return asks.filter((a) => !closed.has(a.id)).map((a) => {
    const was = Number(((a.before ?? {}) as Record<string, unknown>).paidCents);
    return { id: a.id, cents: Number(afterOf(a).cents) || 0, reason: String(afterOf(a).reason ?? ""), by: String(afterOf(a).by ?? ""), at: a.createdAt, paidWhenAsked: Number.isInteger(was) ? was : undefined };
  });
}

/** A decision already written for this request (read inside the caller's locked step). */
async function decidedIn(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], orderId: number, requestId: number): Promise<boolean> {
  const r = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.payment_correct_decided' AND entity_type = 'order' AND entity_id = ${String(orderId)} AND (after->>'requestId')::int = ${requestId} LIMIT 1`);
  return r.rows.length > 0;
}

/** The Owner approves (the correction is made, as the Owner's own Correct) or declines (nothing changes). */
export async function decideCorrection(orderId: number, requestId: number, approve: boolean, owner: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const ask = (await pendingCorrections(orderId)).find((a) => a.id === requestId);
  if (!ask) return { ok: false, message: "This request was already answered." };
  if (approve) {
    const { correctPaidAmount } = await import("@/lib/payment-correct");
    // audit (Admin, Dec 3, 2026): refused, nothing changed, when the amount paid moved since the request was made
    // Payments audit (Dec 3, 2026): still open, and marked approved, inside the correction's own locked step
    const r = await correctPaidAmount(orderId, ask.cents, `${ask.reason} (asked by ${ask.by || "the Secretary"}, approved by ${owner.name})`, owner, ask.paidWhenAsked, async (tx) => {
      if (await decidedIn(tx, orderId, requestId)) return "This request was already answered.";
      await tx.insert(schema.auditLog).values({ userId: owner.userId, action: "order.payment_correct_decided", entityType: "order", entityId: String(orderId), after: { requestId, decision: "approved", by: owner.name } });
      return null;
    });
    if (!r.ok) return ask.paidWhenAsked !== undefined && r.message.startsWith("Not changed") ? { ok: false, message: r.message.replace("Check the amount and correct it again.", "Decline this request and ask again with the right amount.") } : r;
    return r;
  }
  // a decline holds the same order row lock, so it waits for (and then sees) an approval made at the same moment
  const declined = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    if (await decidedIn(tx, orderId, requestId)) return false;
    await tx.insert(schema.auditLog).values({ userId: owner.userId, action: "order.payment_correct_decided", entityType: "order", entityId: String(orderId), after: { requestId, decision: "declined", by: owner.name } });
    return true;
  });
  if (!declined) return { ok: false, message: "This request was already answered." };
  return { ok: true, message: "Declined. Nothing was changed." };
}
