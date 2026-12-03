import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B51 (Complete Rental p8 §6.1: "recurring bookings"; checklist A295 "recurring orders (weekly or
 * monthly repeat)"). Staff repeat one order on other dates (every week or every month, or dates they pick). Each repeat
 * is its own order with the same items, customer and address, made through the same locked booking step (never more
 * than the stock), as a staff hold until the end time staff choose, so nothing is charged and nothing is sent; staff
 * confirm each one as usual. A date whose items are taken is listed and skipped. Owner switch recurringOrdersOn, Off
 * to start: refused (today).
 */
export const MAX_REPEATS = 26;

/** The dates of a repeat: every week or every month after `from`, `count` times (whole calendar days). */
export function repeatDates(from: string, every: "week" | "month", count: number): string[] {
  const out: string[] = [];
  const n = Math.min(MAX_REPEATS, Math.max(0, Math.floor(count)));
  const [y, m, d] = from.split("-").map(Number);
  for (let i = 1; i <= n; i++) {
    const t = every === "week" ? new Date(Date.UTC(y, m - 1, d + 7 * i, 12)) : new Date(Date.UTC(y, m - 1 + i, d, 12));
    // a month without that day (the 31st) is skipped, never moved
    if (every === "month" && t.getUTCDate() !== d) continue;
    out.push(t.toISOString().slice(0, 10));
  }
  return out;
}

export async function repeatOrder(orderId: number, dates: string[], end: Date, userId: number | null): Promise<{ ok: boolean; message: string; made: { date: string; orderId: number }[]; taken: string[] }> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const none = { made: [] as { date: string; orderId: number }[], taken: [] as string[] };
  if (s.recurringOrdersOn !== true && s.recurringOrdersOn !== "true") return { ok: false, message: "Repeat orders are off. The Owner turns them on in Settings.", ...none };
  const list = [...new Set(dates)].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
  if (!list.length || list.length > MAX_REPEATS) return { ok: false, message: `Pick 1 to ${MAX_REPEATS} dates.`, ...none };
  if (!(end instanceof Date) || Number.isNaN(end.getTime()) || end <= new Date()) return { ok: false, message: "The end of the hold must be later than now.", ...none };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found.", ...none };
  const items = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  if (!items.length) return { ok: false, message: "This order has no items to repeat.", ...none };
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const { createOrderWithItems } = await import("@/lib/services/orders");
  const made: { date: string; orderId: number }[] = [];
  const taken: string[] = [];
  for (const date of list) {
    const r = await createOrderWithItems({ items, eventDate: date, channel: "POS", status: "ON_HOLD", holdExpiresAt: end, customer: c ? { name: c.name ?? "Customer", phone: c.phone, email: c.email, address: c.address } : undefined, deliveryAddress: o.deliveryAddress, deliveryTime: o.deliveryTime, notes: `Repeat of order ${orderId}` });
    if (r.ok) made.push({ date, orderId: r.orderId });
    else taken.push(date);
  }
  await db.insert(schema.auditLog).values({ userId, action: "order.repeated", entityType: "order", entityId: String(orderId), after: { made, taken, holdUntil: end.toISOString() } });
  return { ok: made.length > 0, message: `${made.length} repeat${made.length === 1 ? "" : "s"} held${taken.length ? `; not free on ${taken.join(", ")}` : ""}.`, made, taken };
}
