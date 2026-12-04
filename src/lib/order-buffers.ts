import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { lockStock } from "@/lib/stock-lock";
import { sharedUsage, usedOn } from "@/lib/services/availability";
import { MAX_BUFFER_DAYS, orderBufferDays } from "@/lib/rental-buffer-days";

/*
 * Main proof 4 (Dec 3, 2026), checklist A257 (Complete Rental Appendix A p32, "Travel/cleaning buffer on one order: add
 * pre/post buffer to a specific order"). Switch orderBufferDaysOn, Off to start = nothing is shown, read or counted, as
 * today. With it On, the Owner or the Secretary sets, on one order, days held before its delivery (travel, preparation)
 * and days held after its pickup (cleaning). They are kept in the order's event details (bufferBeforeDays,
 * bufferAfterDays; no migration) and counted by getUsage on every channel (rental-buffers.ts addRentalBuffers), the
 * larger of the order's own days and its items' cleaning days (rentalBuffersOn). Setting them locks the order's items
 * (lockStock, the same locks as a booking) and is refused when another booking already has the units on those days, so
 * it can never cause a double booking. Staff only; nothing is charged and nothing is sent to anyone.
 */

export class OrderBufferError extends Error {}
export const orderBufferDaysOn = (s: Record<string, unknown>) => s.orderBufferDaysOn === true || s.orderBufferDaysOn === "true";

const days = (v: unknown, label: string): number => {
  const s = String(v ?? "").trim();
  if (s === "") return 0;
  if (!/^\d{1,2}$/.test(s) || Number(s) > MAX_BUFFER_DAYS) throw new OrderBufferError(`${label}: a whole number of days, 0 to ${MAX_BUFFER_DAYS}.`);
  return Number(s);
};

/** reason: optional, kept in the Activity log (Main proof 2 CR-B41 asked for one; consolidated Dec 3, 2026). */
export type Who = { userId: number | null; role: string; reason?: string | null };

/** Sets one order's own buffer days (0 and 0 takes them off). Returns the days saved. */
export async function setOrderBufferDays(orderId: number, beforeRaw: unknown, afterRaw: unknown, who: Who, settings?: Record<string, unknown>): Promise<{ before: number; after: number }> {
  const st = settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (!orderBufferDaysOn(st)) throw new OrderBufferError("Buffer days on one order are turned off in Settings.");
  if (who.role !== "owner" && who.role !== "secretary") throw new OrderBufferError("Only the Owner or the Secretary can set buffer days on an order.");
  const before = days(beforeRaw, "Days before delivery");
  const after = days(afterRaw, "Days after pickup");
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1).for("update");
    if (!o) throw new OrderBufferError("Order not found.");
    if (["CANCELLED", "PICKED_UP"].includes(o.status)) throw new OrderBufferError("This order is finished or cancelled; its buffer days can't change.");
    const items = await tx.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const ids = [...new Set(items.map((i) => i.productId))];
    await lockStock(tx as never, ids);
    const old = orderBufferDays(o.eventDetails);
    const from = addDays(o.eventDate, -Math.max(before, old.before, 0));
    const to = addDays(o.pickupDate ?? o.eventDate, Math.max(after, old.after, 0));
    const quantities = new Map(((await tx.execute(sql`SELECT id, quantity FROM products WHERE id IN (${sql.join(ids.length ? ids.map((i) => sql`${i}`) : [sql`0`], sql`, `)})`)).rows as { id: number; quantity: number }[]).map((r) => [Number(r.id), Number(r.quantity)]));
    const usedBefore = new Map<number, Awaited<ReturnType<typeof sharedUsage>>>();
    for (const id of ids) usedBefore.set(id, await sharedUsage(id, from, to, tx as never));
    const details = { ...((o.eventDetails ?? {}) as Record<string, string>) };
    delete details.bufferBeforeDays;
    delete details.bufferAfterDays;
    if (before > 0) details.bufferBeforeDays = String(before);
    if (after > 0) details.bufferAfterDays = String(after);
    await tx.update(schema.orders).set({ eventDetails: details }).where(eq(schema.orders.id, orderId));
    // refused when a day that was fine is now short (another booking already has those units)
    for (const id of ids) {
      const now = await sharedUsage(id, from, to, tx as never);
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const was = usedOn(usedBefore.get(id)!, id, d);
        const is = usedOn(now, id, d);
        if (is > (quantities.get(id) ?? 0) && is > was) throw new OrderBufferError(`Not saved: another booking already has this item on ${d}. Nothing was changed.`);
      }
    }
    await tx.insert(schema.auditLog).values({ userId: who.userId, action: "order.buffer_days", entityType: "order", entityId: String(orderId), before: old, after: { before, after, ...(String(who.reason ?? "").trim() ? { reason: String(who.reason).replace(/\s+/g, " ").trim().slice(0, 300) } : {}) } });
    return { before, after };
  });
}
