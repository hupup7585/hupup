/**
 * Price on an order by hand (new plan item 58, Abraham, Dec 2, 2026; "It should work even they have questions").
 * The Owner sets an order's rentals amount by hand, with a reason; it is logged in Activity and can be taken back
 * ("Back to the usual price"). Behind the Owner switch handPriceOn (General Settings), OFF by default: off = exactly
 * today, nobody changes a price by hand.
 *
 * Open questions for Abraham (saved by Hark; built with the safest choice until he answers):
 *  1. The hand price replaces the rentals amount only; delivery and sales tax are still added (the tax stays right).
 *  2. Only on an order with no payment yet (after a payment: Edit order or Refund, as today). Never charges or refunds.
 *  3. No new words for customers: the pay page, receipt and phone show the amounts as today (the items, then one
 *     "Rentals" line for the difference, the line the pay page already uses for a total set by hand).
 */
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const HAND_PRICE_MAX_CENTS = 10_000_000;
export const HAND_REASON_MIN = 5;
export const HAND_REASON_MAX = 300;

export class HandPriceError extends Error {}

export async function handPriceOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = (await getSettings()).handPriceOn as unknown;
  return v === true || v === "true" || v === "on";
}

/** "125" / "$1,250.50" -> cents; null when it is not an amount. */
export function parseHandAmount(raw: string): number | null {
  const t = raw.replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c >= 0 && c <= HAND_PRICE_MAX_CENTS ? c : null;
}

/** Why this order cannot get a hand price now, or null. */
export function handPriceBlocked(o: { status: string; paidCents: number }, hasItems = true): string | null {
  if (o.status === "CANCELLED") return "This order is cancelled.";
  // an order with no item lines (an Owner custom charge) is already an amount set by hand, with no usual price to go back to
  if (!hasItems) return "This order has no rental items, so its amount is already set by hand.";
  if (o.paidCents > 0) return "A payment was made on this order: use Edit order or Refund instead (nothing is charged or refunded here).";
  return null;
}

/**
 * Set (cents) or take back (null) the hand price. Owner only (the caller checks); refused while the switch is off,
 * on a cancelled order or after a payment. The order's total and sales tax follow at once. Logged in Activity.
 */
export async function setHandPrice(orderId: number, cents: number | null, reason: string, by: { userId: number | null; name: string }): Promise<void> {
  // audit (Dec 3, 2026): with the switch off a new hand price is refused, but going back to the usual price always
  // works (an order priced by hand before the switch was turned off is never stuck at that price)
  if (cents !== null && !(await handPriceOn())) throw new HandPriceError("Price by hand is turned off (General Settings).");
  const why = reason.replace(/\s+/g, " ").trim();
  if (cents !== null && (why.length < HAND_REASON_MIN || why.length > HAND_REASON_MAX)) throw new HandPriceError(`Write the reason (${HAND_REASON_MIN} to ${HAND_REASON_MAX} letters).`);
  if (cents !== null && (!Number.isInteger(cents) || cents < 0 || cents > HAND_PRICE_MAX_CENTS)) throw new HandPriceError("Write the amount in dollars and cents.");
  const { recalcSubtotal } = await import("@/lib/orders");
  await db.transaction(async (tx) => {
    const [o] = await tx.select({ status: schema.orders.status, paidCents: schema.orders.paidCents, subtotalCents: schema.orders.subtotalCents, totalCents: schema.orders.totalCents, hand: schema.orders.handPriceCents, handReason: schema.orders.handPriceReason }).from(schema.orders).where(eq(schema.orders.id, orderId)).for("update");
    if (!o) throw new HandPriceError("Order not found.");
    const [line] = await tx.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).limit(1);
    const blocked = handPriceBlocked(o, Boolean(line));
    if (blocked) throw new HandPriceError(blocked);
    if (cents === null && o.hand === null) throw new HandPriceError("This order already has the usual price.");
    await tx
      .update(schema.orders)
      .set(cents === null ? { handPriceCents: null, handPriceReason: null, handPriceBy: null, handPriceAt: null } : { handPriceCents: cents, handPriceReason: why, handPriceBy: by.name, handPriceAt: new Date() })
      .where(eq(schema.orders.id, orderId));
    await recalcSubtotal(tx as never, orderId);
    const [after] = await tx.select({ subtotalCents: schema.orders.subtotalCents, totalCents: schema.orders.totalCents }).from(schema.orders).where(eq(schema.orders.id, orderId));
    // audit (Dec 2, 2026): a line in the order's Status History too, like every other change to an order
    const m = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;
    await tx.insert(schema.orderStatusHistory).values({
      orderId,
      fromStatus: o.status as never,
      toStatus: o.status as never,
      userId: by.userId,
      reason: (cents === null ? `Rentals back to the usual price (${m(after?.subtotalCents)}, was ${m(o.subtotalCents)} set by hand) by ${by.name}` : `Rentals set by hand to ${m(cents)} (was ${m(o.subtotalCents)}) by ${by.name}: ${why}`).slice(0, 1000),
    });
    await tx.insert(schema.auditLog).values({
      userId: by.userId,
      action: cents === null ? "order.hand_price_removed" : "order.hand_price_set",
      entityType: "order",
      entityId: String(orderId),
      before: { rentalsCents: o.subtotalCents, totalCents: o.totalCents, handPriceCents: o.hand, reason: o.handReason },
      after: { rentalsCents: after?.subtotalCents ?? null, totalCents: after?.totalCents ?? null, handPriceCents: cents, reason: cents === null ? `Back to the usual price${why ? `: ${why}` : ""}` : why },
    });
  });
}
