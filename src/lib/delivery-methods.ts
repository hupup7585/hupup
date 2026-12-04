import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B59 (Complete Rental p9 §7: "delivery methods such as delivery, customer pickup, and separately approved
 * staffed service; each method may have its own fee and allowed items"; checklist A148, A149). Owner switch
 * deliveryMethodsOn, Off to start: every order is delivered and priced as today, and setDeliveryMethod is refused.
 *
 * The Owner's list deliveryMethodRules, one method a line: the method, a colon, its fee, and optionally the items it
 * allows ("items" and item numbers). Delivery is always there and keeps today's delivery price.
 *   pickup: $0
 *   staffed: $75 items 12, 13
 * Staff choose the method on one order (saved in its event details, staff only), with the Activity log. A method other
 * than delivery replaces the delivery charge with the method's fee when the order is priced (the Owner's delivery price
 * by hand still wins). Only before any payment; nothing is charged or refunded here. Staffed service needs the Owner.
 */
import { DELIVERY_METHODS, parseMethodRules, type DeliveryMethod } from "@/lib/delivery-method-rules";
export { DELIVERY_METHODS, parseMethodRules, methodRulesRule, type DeliveryMethod, type MethodRule } from "@/lib/delivery-method-rules";

async function settings(): Promise<Record<string, unknown>> {
  return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
}
const on = (s: Record<string, unknown>) => s.deliveryMethodsOn === true || s.deliveryMethodsOn === "true";

/** The order's method (delivery when none is set). */
export function methodOf(eventDetails: unknown): DeliveryMethod {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  return (DELIVERY_METHODS as readonly string[]).includes(String(d.deliveryMethod)) ? (d.deliveryMethod as DeliveryMethod) : "delivery";
}

/** The fee that replaces the delivery charge for this order; null = today's delivery price (switch Off, or delivery). */
export async function deliveryMethodCentsFor(orderId: number): Promise<number | null> {
  const s = await settings();
  if (!on(s)) return null;
  const r = await db.execute(sql`SELECT event_details->>'deliveryMethod' AS m FROM orders WHERE id = ${orderId}`);
  const method = methodOf({ deliveryMethod: (r.rows[0] as { m: string | null } | undefined)?.m });
  if (method === "delivery") return null;
  const rule = parseMethodRules(s.deliveryMethodRules).rules.find((x) => x.method === method);
  return rule ? rule.feeCents : null;
}

/** Choose one order's method. Checked against the Owner's list and its allowed items; logged; the order is priced again. */
export async function setDeliveryMethod(orderId: number, methodRaw: string, by: { userId: number | null; role: string }): Promise<{ ok: boolean; message: string }> {
  const s = await settings();
  if (!on(s)) return { ok: false, message: "Delivery methods are off. The Owner turns them on in Settings." };
  if (!(DELIVERY_METHODS as readonly string[]).includes(methodRaw)) return { ok: false, message: "Pick delivery, customer pickup or staffed service." };
  const method = methodRaw as DeliveryMethod;
  if (method === "staffed" && by.role !== "owner") return { ok: false, message: "Only the Owner can choose staffed service." };
  const rule = parseMethodRules(s.deliveryMethodRules).rules.find((x) => x.method === method);
  if (method !== "delivery" && !rule) return { ok: false, message: "This method is not on the Owner's list of delivery methods." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (o.status === "CANCELLED") return { ok: false, message: "This order is cancelled." };
  if (o.paidCents > 0) return { ok: false, message: "A payment was made on this order, so its delivery method stays as it is." };
  if (rule?.items) {
    const lines = await db.select({ productId: schema.orderItems.productId, name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, orderId));
    const not = lines.filter((l) => !rule.items!.includes(l.productId));
    if (not.length) return { ok: false, message: `${[...new Set(not.map((l) => l.name))].join(", ")} can't go by this method.` };
  }
  const before = methodOf(o.eventDetails);
  if (before === method) return { ok: true, message: "No change." };
  const details = { ...((o.eventDetails ?? {}) as Record<string, string>) };
  if (method === "delivery") delete details.deliveryMethod;
  else details.deliveryMethod = method;
  await db.update(schema.orders).set({ eventDetails: details, totalCents: null }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.delivery_method", entityType: "order", entityId: String(orderId), before: { method: before }, after: { method, feeCents: rule?.feeCents ?? null } });
  const { ensurePriced } = await import("@/lib/services/pricing");
  await ensurePriced(orderId);
  return { ok: true, message: "Saved. The order was priced again." };
}
