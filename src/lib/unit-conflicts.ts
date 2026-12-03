import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";
import { lastHeldDay } from "@/lib/services/availability";
import { holdsUnitsSql } from "@/lib/units";

/**
 * New plan CR-A-253–255 + CR-16-3 (Complete spec p.15, p.32; approved by Abraham Dec 3, 2026, 1:39 PM ET): a Conflicts
 * list on Equipment Units. An upcoming booking that holds units but is short of a unit on a day (for example after a
 * booked unit was marked Damaged and no other unit was free), or that sits on a unit that is not Available, is listed
 * with a link to its order. Read only. Behind unitConflictsOn (All Settings, Delivery, Off): Off = not shown, as today
 * (the Owner's conflict email is unchanged either way).
 */
export const unitConflictsOn = (st: Record<string, unknown> | null | undefined) => st?.unitConflictsOn === true;
export type UnitConflict = { orderId: number; product: string; day: string; needed: number; booked: number; notAvailable: number };

export async function listUnitConflicts(today = todayISO(), daysAhead = 60): Promise<UnitConflict[]> {
  const until = addDays(today, daysAhead);
  const orders = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate })
    .from(schema.orders)
    .where(and(holdsUnitsSql(), sql`coalesce(${schema.orders.pickupDate}, ${schema.orders.eventDate}) >= ${today}`, sql`${schema.orders.eventDate} <= ${until}`));
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const units = await db.select({ id: schema.equipmentUnits.id, productId: schema.equipmentUnits.productId, status: schema.equipmentUnits.status }).from(schema.equipmentUnits);
  const unitOf = new Map(units.map((u) => [u.id, u]));
  const withUnits = new Set(units.map((u) => u.productId));
  const items = (await db.select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, ids))).filter((i) => withUnits.has(i.productId));
  if (!items.length) return [];
  const names = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, [...new Set(items.map((i) => i.productId))]))).map((p) => [p.id, p.name]));
  const booked = await db.select().from(schema.unitBookings).where(and(inArray(schema.unitBookings.orderId, ids), gte(schema.unitBookings.day, today)));
  const out: UnitConflict[] = [];
  const byOrder = new Map(orders.map((o) => [o.id, o]));
  // one line per order, item and day: the same item on two lines of one order is added up
  const need = new Map<string, number>();
  for (const i of items) need.set(`${i.orderId}|${i.productId}`, (need.get(`${i.orderId}|${i.productId}`) ?? 0) + i.qty);
  for (const [key, qty] of need) {
    const [orderId, productId] = key.split("|").map(Number);
    const o = byOrder.get(orderId)!;
    const last = lastHeldDay(o.eventDate, o.pickupDate);
    for (let d = o.eventDate < today ? today : o.eventDate; d <= last; d = addDays(d, 1)) {
      const mine = booked.filter((b) => b.orderId === orderId && b.day === d && unitOf.get(b.unitId)?.productId === productId);
      const notAvailable = mine.filter((b) => unitOf.get(b.unitId)?.status !== "available").length;
      if (mine.length < qty || notAvailable > 0) out.push({ orderId, product: names.get(productId) ?? "Item", day: d, needed: qty, booked: mine.length, notAvailable });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.orderId - b.orderId || a.product.localeCompare(b.product));
}
