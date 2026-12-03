/**
 * Payments decision Y18 alternative (Dec 3, 2026): Abraham decided that bookings already made as Thursday to Sunday keep
 * their 1.5 times price when the offer is turned off later (offers.ts, Q28). The alternative, MONEY, Owner only, OFF:
 * with the switch thuSunRepriceOn, the Offers page lists the bookings that still carry that price while the offer is off
 * and have nothing paid, with what each would cost without it; only the Owner's confirmed button reprices them, one
 * Activity entry each. It never runs by itself, never touches an order with a payment, never charges or refunds.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { OFFER_NOTES } from "@/lib/offers";

export type RepriceRow = { id: number; eventDate: string; rentalsNowCents: number; rentalsAfterCents: number };

async function switches(): Promise<{ shown: boolean; offerOn: boolean }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const on = (v: unknown) => v === true || v === "true" || v === "on";
  return { shown: on(s.thuSunRepriceOn), offerOn: on(s.offerThuSunOn) };
}

/** The candidate orders: Thursday to Sunday price, nothing paid, not cancelled (only while the switch is on and the offer off). */
async function candidates() {
  const sw = await switches();
  if (!sw.shown || sw.offerOn) return [];
  return db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.offerNote, OFFER_NOTES.thuSun), eq(schema.orders.paidCents, 0), ne(schema.orders.status, "CANCELLED")));
}

/** The rentals amount of this order without the Thursday to Sunday price (worked out, then rolled back: nothing is saved). */
async function rentalsWithout(orderId: number): Promise<number | null> {
  const UNDO = new Error("undo");
  let out: number | null = null;
  const { recalcSubtotal } = await import("@/lib/orders");
  await db
    .transaction(async (tx) => {
      await tx.execute(sql`UPDATE orders SET offer_note = NULL WHERE id = ${orderId}`);
      await recalcSubtotal(tx as never, orderId);
      out = Number(((await tx.execute(sql`SELECT subtotal_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { subtotal_cents: number }).subtotal_cents);
      throw UNDO;
    })
    .catch((e) => {
      if (e !== UNDO) throw e;
    });
  return out;
}

/** What would change (nothing is saved). Empty while the switch is off or the offer is on. */
export async function thuSunRepricePreview(): Promise<RepriceRow[]> {
  const out: RepriceRow[] = [];
  for (const o of await candidates()) {
    const after = await rentalsWithout(o.id);
    if (after !== null && after !== o.subtotalCents) out.push({ id: o.id, eventDate: o.eventDate, rentalsNowCents: o.subtotalCents, rentalsAfterCents: after });
  }
  return out;
}

/** Reprices the listed orders (Owner only; each still a candidate at that moment). Returns how many changed. */
export async function thuSunRepriceApply(ids: number[], by: { userId: number | null; role: string; name: string }): Promise<number> {
  if (by.role !== "owner") throw new Error("Only the Owner can reprice bookings.");
  const want = new Set(ids.filter((n) => Number.isInteger(n) && n > 0));
  const { recalcSubtotal } = await import("@/lib/orders");
  const { ensurePriced } = await import("@/lib/order-pricing");
  let n = 0;
  for (const o of await candidates()) {
    if (!want.has(o.id)) continue;
    const done = await db.transaction(async (tx) => {
      const [now] = await tx.select({ paid: schema.orders.paidCents, note: schema.orders.offerNote, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, o.id)).for("update");
      if (!now || now.paid !== 0 || now.note !== OFFER_NOTES.thuSun || now.status === "CANCELLED") return false;
      await tx.execute(sql`UPDATE orders SET offer_note = NULL WHERE id = ${o.id}`);
      await recalcSubtotal(tx as never, o.id);
      return true;
    });
    if (!done) continue;
    await ensurePriced(o.id);
    const [after] = await db.select({ subtotalCents: schema.orders.subtotalCents, totalCents: schema.orders.totalCents }).from(schema.orders).where(eq(schema.orders.id, o.id));
    await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.thu_sun_repriced", entityType: "order", entityId: String(o.id), before: { rentalsCents: o.subtotalCents, totalCents: o.totalCents, offerNote: o.offerNote }, after: { rentalsCents: after?.subtotalCents ?? null, totalCents: after?.totalCents ?? null, by: by.name } });
    await db.insert(schema.orderStatusHistory).values({ orderId: o.id, fromStatus: o.status, toStatus: o.status, userId: by.userId, reason: `Repriced without Thursday to Sunday (the offer is off) by ${by.name}` });
    n++;
  }
  return n;
}
