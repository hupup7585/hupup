import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { MAX_BUFFER_DAYS } from "@/lib/rental-buffer-days";

/*
 * Main proof CR-B41 (Complete Rental p6 §5.1, checklist A257 "travel/cleaning buffer on one order"): staff set one
 * order's own buffer days, before its event (setup or travel) and after its pickup (cleaning). Owner switch
 * orderBuffersOn, Off to start: refused, nothing saved (today). Saved in the order's event details (bufferBeforeDays,
 * bufferAfterDays; staff only, never shown to customers), with a reason, in the Activity log. The order's items are
 * locked like a booking; when the new days would take a unit another booking already has, nothing changes.
 */
export class OrderBufferError extends Error {}

const days = (v: unknown, label: string): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_BUFFER_DAYS) throw new OrderBufferError(`${label}: a whole number of days, 0 to ${MAX_BUFFER_DAYS}, or empty for the item's own.`);
  return n;
};

export async function setOrderBuffers(orderId: number, input: { before?: unknown; after?: unknown; reason?: unknown }, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const on = await db.execute(sql`SELECT 1 FROM app_settings WHERE key = 'orderBuffersOn' AND value IN ('true'::jsonb, '"true"'::jsonb)`);
  if (!on.rows.length) return { ok: false, message: "Buffer days for one order are off. The Owner turns them on in Settings." };
  let before: number | null;
  let after: number | null;
  try {
    before = days(input.before, "Days before the event");
    after = days(input.after, "Days after pickup");
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!reason) return { ok: false, message: "Write the reason (for example: long drive, extra cleaning)." };
  class Taken extends Error {}
  try {
    const out = await db.transaction(async (tx) => {
      const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1).for("update");
      if (!o) throw new OrderBufferError("Order not found.");
      const items = await tx.select({ productId: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
      const ids = [...new Set(items.map((i) => i.productId))].sort((a, b) => a - b);
      const { lockStock } = await import("@/lib/stock-lock");
      await lockStock(tx as never, ids);
      const prev = (o.eventDetails ?? {}) as Record<string, string>;
      const next: Record<string, string> = { ...prev };
      delete next.bufferBeforeDays;
      delete next.bufferAfterDays;
      if (before !== null) next.bufferBeforeDays = String(before);
      if (after !== null) next.bufferAfterDays = String(after);
      await tx.update(schema.orders).set({ eventDetails: next }).where(eq(schema.orders.id, orderId));
      // every day this order now holds must still fit: no unit counted twice
      const { sharedUsage, usedOn } = await import("@/lib/services/availability");
      const pickup = o.pickupDate ?? addDays(o.eventDate, 1);
      const from = addDays(o.eventDate, -(before ?? 0));
      const to = addDays(pickup, after ?? 0);
      for (const id of ids) {
        const [p] = await tx.select({ quantity: schema.products.quantity, name: schema.products.name }).from(schema.products).where(eq(schema.products.id, id)).limit(1);
        if (!p) continue;
        const usage = await sharedUsage(id, from, to, tx as never);
        for (let d = from; d <= to; d = addDays(d, 1)) if (usedOn(usage, id, d) > p.quantity) throw new Taken(`${p.name} is booked by another order on ${d}, so these buffer days don't fit. Nothing was changed.`);
      }
      await tx.insert(schema.auditLog).values({ userId, action: "order.buffer_days", entityType: "order", entityId: String(orderId), before: { bufferBeforeDays: prev.bufferBeforeDays ?? null, bufferAfterDays: prev.bufferAfterDays ?? null }, after: { bufferBeforeDays: before, bufferAfterDays: after, reason } });
      return { ok: true, message: "Saved. This order holds its units for these days too." };
    });
    return out;
  } catch (e) {
    if (e instanceof Taken || e instanceof OrderBufferError) return { ok: false, message: e.message };
    throw e;
  }
}
