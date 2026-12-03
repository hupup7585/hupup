/**
 * Payments decision Y2 alternative (Dec 3, 2026): the Owner sets one order's delivery price by hand, with a reason.
 * Behind the Owner switch deliveryOwnerOverrideOn (All settings), OFF by default: off = exactly today, nobody changes a
 * delivery price (Owner included, Abraham Nov 15, 2026). Owner only (the caller checks role === "owner"); only on an
 * order with no payment yet; never charges or refunds. No database change: each change is one Activity (audit log)
 * entry, and the newest entry for the order is the price in force. The order is priced again at once.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export class DeliveryOverrideError extends Error {}
const SET = "order.delivery_override_set";
const REMOVED = "order.delivery_override_removed";
export const DELIVERY_OVERRIDE_MAX_CENTS = 100_000;

export async function deliveryOverrideOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = ((await getSettings()) as unknown as Record<string, unknown>).deliveryOwnerOverrideOn;
  return v === true || v === "true" || v === "on";
}

/** The newest hand-set delivery price of this order (with its reason), or null. */
export async function deliveryOverrideEntry(orderId: number): Promise<{ cents: number; reason: string; at: Date } | null> {
  const [r] = await db
    .select({ action: schema.auditLog.action, after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), inArray(schema.auditLog.action, [SET, REMOVED])))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if (!r || r.action !== SET) return null;
  const a = (r.after ?? {}) as { deliveryCents?: unknown; reason?: unknown };
  const c = Number(a.deliveryCents);
  return Number.isInteger(c) && c >= 0 ? { cents: c, reason: String(a.reason ?? ""), at: r.at } : null;
}

/** The delivery price set by hand, used when the order is priced; null = the usual price (always null while the switch is off). */
export async function deliveryOverrideFor(orderId: number): Promise<number | null> {
  if (!(await deliveryOverrideOn())) return null;
  return (await deliveryOverrideEntry(orderId))?.cents ?? null;
}

/** Set (cents) or take back (null). Refused while the switch is off, on a cancelled order or after a payment. */
export async function setDeliveryOverride(orderId: number, cents: number | null, reason: string, by: { userId: number | null; name: string; role: string }): Promise<void> {
  if (by.role !== "owner") throw new DeliveryOverrideError("Only the Owner can set a delivery price by hand.");
  if (!(await deliveryOverrideOn())) throw new DeliveryOverrideError("Delivery price by hand is turned off (All settings).");
  const why = reason.replace(/\s+/g, " ").trim();
  if (cents !== null && (why.length < 5 || why.length > 300)) throw new DeliveryOverrideError("Write the reason (5 to 300 letters).");
  if (cents !== null && (!Number.isInteger(cents) || cents < 0 || cents > DELIVERY_OVERRIDE_MAX_CENTS)) throw new DeliveryOverrideError("Write the delivery price in dollars and cents.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new DeliveryOverrideError("Order not found.");
  if (o.status === "CANCELLED") throw new DeliveryOverrideError("This order is cancelled.");
  if (o.paidCents > 0) throw new DeliveryOverrideError("A payment was made on this order: nothing is charged or refunded here.");
  const now = await deliveryOverrideEntry(orderId);
  if (cents === null && !now) throw new DeliveryOverrideError("This order already has the usual delivery price.");
  const m = (c: number) => `$${(c / 100).toFixed(2)}`;
  await db.insert(schema.auditLog).values({
    userId: by.userId,
    action: cents === null ? REMOVED : SET,
    entityType: "order",
    entityId: String(orderId),
    before: { deliveryCents: o.deliveryFeeCents, totalCents: o.totalCents, handDeliveryCents: now?.cents ?? null },
    after: { deliveryCents: cents, reason: cents === null ? "Back to the usual delivery price" : why, by: by.name },
  });
  await db.insert(schema.orderStatusHistory).values({
    orderId,
    fromStatus: o.status,
    toStatus: o.status,
    userId: by.userId,
    reason: (cents === null ? `Delivery back to the usual price (was ${m(o.deliveryFeeCents)} set by hand) by ${by.name}` : `Delivery set by hand to ${m(cents)} (was ${m(o.deliveryFeeCents)}) by ${by.name}: ${why}`).slice(0, 1000),
  });
  // priced again now (the total and the sales tax follow)
  await db.update(schema.orders).set({ totalCents: null }).where(and(eq(schema.orders.id, orderId), eq(schema.orders.paidCents, 0)));
  const { ensurePriced } = await import("@/lib/order-pricing");
  await ensurePriced(orderId);
}
