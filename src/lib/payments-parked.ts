import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cleanWords } from "@/lib/draft-words";

/**
 * Payments: the parked items, built around Abraham's open questions (Hark for Abraham, Dec 3, 2026: "It should work
 * even they have questions"). Each has its own Admin switch, Off by default = exactly as today; every new word a
 * customer sees is a draft until Abraham approves it (an empty approved copy = nothing shown or sent).
 *  - A61 depositPerOrderOn: the Owner types one order's own deposit.
 *  - A65/A66 paymentPolicyPerOrderOn: a policy for one order (before the customer's), and a policy made from the order.
 *  - A84 offlineReceiptOn: an email receipt after a hand payment (approved subject and words).
 *  - A85 cashPerOrderOn: cash left off one order's payment page.
 *  - A97 giftCardPayPageOn: a gift card code box on the payment page (with giftCardsOn and approved words).
 *  - A108 damageWaiverGiveBackOn: the damage waiver given back as a discount of the same amount (Owner).
 *  - A109 orderTipsOn: a tip line, amount only, no tax (approved line name).
 * Nothing here charges, refunds or voids a card. Every change is in the audit log.
 */
type S = Record<string, unknown>;
type By = { userId: number | null; name: string };
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export const depositPerOrderOn = (s: S) => on(s.depositPerOrderOn);
export const policyPerOrderOn = (s: S) => on(s.paymentPolicyPerOrderOn);
export const offlineReceiptOn = (s: S) => on(s.offlineReceiptOn);
export const cashPerOrderOn = (s: S) => on(s.cashPerOrderOn);
export const giveBackWaiverOn = (s: S) => on(s.damageWaiverGiveBackOn);
export const orderTipsOn = (s: S) => on(s.orderTipsOn);
/** A97: the box shows only with both switches On and the words approved. */
export const giftCardBoxWords = (s: S): string => (on(s.giftCardPayPageOn) && on(s.giftCardsOn) && cleanWords(s.giftCardPayPageDone) && cleanWords(s.giftCardPayPageNo) ? cleanWords(s.giftCardPayPageWords) : "");
/** A97: the approved result lines (only used while the box shows). */
export const giftCardBoxLines = (s: S) => ({ done: cleanWords(s.giftCardPayPageDone), no: cleanWords(s.giftCardPayPageNo) });
/** A109: the approved tip line name, or "" (no tip line). */
export const tipLineName = (s: S): string => (orderTipsOn(s) ? cleanWords(s.tipLineName).replace(/\s+/g, " ").slice(0, 60) : "");

/** A61: the deposit for one day of the plan: the Owner's own amount for this order while the switch is On. */
export function orderDepositOverride(s: S, o: { depositOverrideCents?: number | null; total: number }): number | null {
  if (!depositPerOrderOn(s) || o.depositOverrideCents == null || o.depositOverrideCents < 1) return null;
  return Math.min(Math.max(0, o.total), o.depositOverrideCents);
}

async function audit(by: By, action: string, orderId: number, before: unknown, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId: by.userId, action, entityType: "order", entityId: String(orderId), before: before as never, after: { ...after, by: by.name } });
}

/** A61: saves (or clears with null) the order's own deposit. */
export async function setOrderDeposit(orderId: number, cents: number | null, by: By): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select({ id: schema.orders.id, was: schema.orders.depositOverrideCents, total: schema.orders.totalCents, sub: schema.orders.subtotalCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const total = o.total ?? o.sub;
  if (cents !== null && (!Number.isInteger(cents) || cents < 1 || cents > total)) return { ok: false, message: `Enter a deposit from $0.01 to the order total (${usd(total)}), or leave it empty for the usual rule.` };
  await db.update(schema.orders).set({ depositOverrideCents: cents }).where(eq(schema.orders.id, orderId));
  await audit(by, "order.deposit_override", orderId, { cents: o.was }, { cents });
  return { ok: true, message: cents === null ? "This order uses the usual deposit rule again." : `This order's deposit is ${usd(cents)}. Nothing was charged.` };
}

/** A65: saves (or clears) the order's own payment policy. */
export async function setOrderPolicy(s: S, orderId: number, policyId: string | null, by: By): Promise<{ ok: boolean; message: string }> {
  const { policyById } = await import("@/lib/payment-policies");
  const p = policyId ? policyById(s, policyId) : null;
  if (policyId && !p) return { ok: false, message: "Choose a policy from the list." };
  const [o] = await db.select({ id: schema.orders.id, was: schema.orders.paymentPolicyId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  await db.update(schema.orders).set({ paymentPolicyId: p?.id ?? null }).where(eq(schema.orders.id, orderId));
  await audit(by, "order.payment_policy", orderId, { policyId: o.was }, { policyId: p?.id ?? null, name: p?.name ?? null });
  return { ok: true, message: p ? `This order now has ${p.name}.` : "This order uses the customer's policy again." };
}

/** A85: cash on or off this order's payment page. */
export async function setCashHidden(orderId: number, hidden: boolean, by: By): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select({ id: schema.orders.id, was: schema.orders.cashHidden }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  await db.update(schema.orders).set({ cashHidden: hidden }).where(eq(schema.orders.id, orderId));
  await audit(by, "order.cash_hidden", orderId, { hidden: o.was }, { hidden });
  return { ok: true, message: hidden ? "Cash is left off this order's payment page." : "Cash shows on this order's payment page as usual." };
}

/** A84: the receipt email after a hand payment, or a reason nothing was sent. Never throws (the payment is kept). */
export async function sendOfflineReceipt(s: S, orderId: number, cents: number, methodName: string, userId: number | null): Promise<{ sent: boolean; why?: string }> {
  try {
    if (!offlineReceiptOn(s)) return { sent: false, why: "off" };
    const subject = cleanWords(s.offlineReceiptSubject);
    const words = cleanWords(s.offlineReceiptWords);
    if (!subject || !words) return { sent: false, why: "words not approved" };
    const r = (await db.execute(sql`SELECT o.id, COALESCE(o.total_cents, o.subtotal_cents)::int AS total, o.paid_cents::int AS paid, c.email FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ${orderId}`)).rows[0] as { id: number; total: number; paid: number; email: string | null } | undefined;
    const to = String(r?.email ?? "").trim();
    if (!r || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { sent: false, why: "no email" };
    const { orderNumber } = await import("@/lib/order-number");
    const v: Record<string, string> = { order: orderNumber(orderId), amount: usd(cents), method: methodName, balance: usd(Math.max(0, Number(r.total) - Number(r.paid))) };
    const fill = (t: string) => t.replace(/\{(order|amount|method|balance)\}/g, (_, k: string) => v[k]);
    const { sendOrHoldInvoiceEmail } = await import("@/lib/invoice-send");
    const out = await sendOrHoldInvoiceEmail({ to, subject: fill(subject), body: fill(words), userId });
    await db.insert(schema.auditLog).values({ userId, action: "order.offline_receipt", entityType: "order", entityId: String(orderId), after: { cents, to, sent: out.sent, held: out.held?.toISOString() ?? null } });
    return { sent: out.sent || Boolean(out.held) };
  } catch (e) {
    console.error("[offline receipt] not sent", (e as Error).message);
    return { sent: false, why: "error" };
  }
}

/** A108: the order's damage waiver line (by the approved line name), or null. */
export async function waiverLineOf(s: S, orderId: number): Promise<{ id: number; amountCents: number; name: string; taxable: boolean } | null> {
  const name = String(s.damageWaiverLineName ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return null;
  const [l] = await db.select({ id: schema.orderServices.id, amountCents: schema.orderServices.amountCents, name: schema.orderServices.name, taxable: schema.orderServices.taxable }).from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), eq(schema.orderServices.name, name))).limit(1);
  return l ?? null;
}

export const WAIVER_GIVEN_BACK = "Damage waiver given back";

/** A108: gives back the waiver as a whole-order discount of the same amount, once. Nothing is refunded by itself. */
export async function giveBackWaiver(s: S, orderId: number, by: By): Promise<{ ok: boolean; message: string }> {
  const line = await waiverLineOf(s, orderId);
  if (!line) return { ok: false, message: "This order has no damage waiver line." };
  const done = (await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.waiver_given_back' AND entity_id = ${String(orderId)} LIMIT 1`)).rows.length > 0;
  if (done) return { ok: false, message: "The damage waiver was already given back on this order." };
  // A discount on the whole order also lowers the sales tax, which matches a taxed waiver line. An untaxed waiver line
  // is taken off instead (the same money back, with no change to the tax).
  if (!line.taxable) {
    const { removeService } = await import("@/lib/order-services");
    try {
      await removeService(orderId, line.id, by.userId);
    } catch (e) {
      return { ok: false, message: (e as Error).message || "Not saved." };
    }
    await audit(by, "order.waiver_given_back", orderId, null, { cents: line.amountCents, removedLine: line.id });
    return { ok: true, message: `Damage waiver of ${usd(line.amountCents)} given back (the untaxed line was taken off). If it was already paid, the order shows a refund due; nothing was refunded here.` };
  }
  const { addDiscount } = await import("@/lib/order-discounts");
  try {
    const r = await addDiscount(orderId, { type: "amount", value: (line.amountCents / 100).toFixed(2), lineId: null, afterDelivery: true, reason: WAIVER_GIVEN_BACK }, by.userId);
    await audit(by, "order.waiver_given_back", orderId, null, { cents: r.cents, serviceId: r.serviceId });
    return { ok: true, message: `Damage waiver of ${usd(r.cents)} given back as a discount. If it was already paid, the order shows a refund due; nothing was refunded here.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message || "Not saved." };
  }
}

/** A109: adds a tip line (amount only, no sales tax) under the approved name. */
export async function addTip(s: S, orderId: number, cents: number, by: By): Promise<{ ok: boolean; message: string }> {
  const name = tipLineName(s);
  if (!name) return { ok: false, message: "The tip line name is not approved yet (Payments, More Payment Tools)." };
  if (!Number.isInteger(cents) || cents <= 0 || cents > 100_000) return { ok: false, message: "Enter a tip from $0.01 to $1,000.00." };
  const { addService } = await import("@/lib/order-services");
  try {
    const row = await addService(orderId, { name, amount: (cents / 100).toFixed(2), taxable: false }, by.userId);
    return { ok: true, message: `${name} of ${usd(row.amountCents)} added to the order (no tax). Nothing was charged.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message || "Not saved." };
  }
}
