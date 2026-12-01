/*
 * Hark for Abraham, Nov 30, 2026, 10:21 PM ET: a payment link paid in full is closed. The page shows the paid
 * confirmation instead of the pay form, and the pay button's action takes nothing more (it only takes payment for a day
 * still waiting for it). Paid in full = money on the booking, nothing left due, and no day still waiting or flagged.
 */
type Day = { order: { status: string; paidCents: number } };

export function linkPaidInFull(group: { paid: boolean; due: number; orders: Day[] }): boolean {
  if (!group.paid || group.due > 0) return false;
  if (!group.orders.some((d) => d.order.paidCents > 0)) return false;
  if (group.orders.some((d) => ["PENDING_PAYMENT", "HOLD", "ON_HOLD", "NEEDS_ATTENTION"].includes(d.order.status))) return false;
  return group.orders.some((d) => ["CONFIRMED", "DELIVERED", "PICKED_UP"].includes(d.order.status));
}
