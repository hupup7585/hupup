import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensurePriced, pricingProblem } from "@/lib/services/pricing";

/*
 * Main proof 4 (Dec 3, 2026), checklist A328 (Complete Rental Appendix A p34, "Force recalculation of totals: re-run
 * pricing after rule changes"). Switch recalcTotalsOn, Off to start = no button, nothing runs, as today (totals are
 * worked out again only when an order is edited or moved). With it On, the Owner can press Recalculate Totals on an
 * order that has no money on it yet: its prices, delivery and sales tax are worked out again from today's Catalog,
 * offers and rules, through the same pricing step every channel uses (ensurePriced). A price set by hand, a price
 * frozen once confirmed (lockLinePricesWhenConfirmed) and a delivery set by hand are kept, as in any recalculation.
 * Refused once anything is paid (the customer's price never moves after money is taken), and for a delivered,
 * picked-up or cancelled order. Nothing is charged or refunded and nothing is sent; the change is in the activity log.
 * If the order can't be priced now (for example its address is outside every delivery area), the old totals are put
 * back and the reason is shown.
 */

export class RecalcError extends Error {}
export const recalcTotalsOn = (s: Record<string, unknown>) => s.recalcTotalsOn === true || s.recalcTotalsOn === "true";
export const RECALC_BLOCKED_STATUSES = ["CANCELLED", "DELIVERED", "PICKED_UP"] as const;

type Totals = { subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number | null };
const pick = (o: Totals): Totals => ({ subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, totalCents: o.totalCents });

export async function recalcOrderTotals(orderId: number, who: { userId: number | null; role: string }, settings?: Record<string, unknown>): Promise<{ before: Totals; after: Totals }> {
  const st = settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (!recalcTotalsOn(st)) throw new RecalcError("Recalculating totals is turned off in Settings.");
  if (who.role !== "owner") throw new RecalcError("Only the Owner can recalculate an order's totals.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new RecalcError("Order not found.");
  if ((RECALC_BLOCKED_STATUSES as readonly string[]).includes(o.status)) throw new RecalcError("This order is delivered, picked up or cancelled, so its totals stay as they are.");
  if (o.paidCents > 0) throw new RecalcError("Payment was already taken on this order, so its price does not change here.");
  const before = pick(o as Totals);
  const saved = { totalCents: o.totalCents, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, deliveryZone: o.deliveryZone };
  // the same step a moved, unpaid order takes today (orders/actions.ts): clear the totals, then price it again
  await db.update(schema.orders).set({ totalCents: null, deliveryFeeCents: 0, taxCents: 0, deliveryZone: null }).where(eq(schema.orders.id, orderId));
  if (!(await ensurePriced(orderId))) {
    const why = (await pricingProblem(orderId)) ?? "This order could not be priced.";
    await db.update(schema.orders).set(saved).where(eq(schema.orders.id, orderId));
    throw new RecalcError(`Not recalculated: ${why} The old totals were kept.`);
  }
  const [n] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const after = pick(n as Totals);
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.recalculated", entityType: "order", entityId: String(orderId), before, after });
  return { before, after };
}
