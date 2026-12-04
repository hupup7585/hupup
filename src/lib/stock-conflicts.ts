import { and, asc, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { ACTIVE_ORDER_SQL, getUsage, usedOn } from "@/lib/services/availability";

/*
 * Main proof 4 (Dec 3, 2026), checklist A253, A254, A255 and A335 (Complete Rental Appendix A p32-35). Read only:
 * nothing here changes an order, a unit, a price or money, and nothing is sent to anyone. Staff-only words.
 *
 *  - A254 / A255, switch stockConflictListOn (Off to start = the Inventory Problems card shows exactly what it shows
 *    today): every upcoming day where an item is booked beyond what it owns, with the orders that hold it that day, so
 *    staff can open each order that causes the conflict.
 *  - A253, the same switch: close turnarounds. Since Abraham's Nov 24 rule the pickup day is free for a new booking, so
 *    a unit picked up in the morning can go out again the same day. When an item's units picked up on a day plus its
 *    units going out that day are more than it owns, the same unit has to come back and go out again on that day: the
 *    bookings are "too close together to deliver" unless the crew plans it. The list names both sets of orders.
 *  - A335, switch lateReturnsOn (Off to start = nothing listed): orders still marked Delivered after their pickup day
 *    (the equipment was not brought back, or the pickup was not marked).
 */

type Settings = Record<string, unknown>;
const isOn = (v: unknown) => v === true || v === "true";
export const stockConflictListOn = (s: Settings) => isOn(s.stockConflictListOn);
export const lateReturnsOn = (s: Settings) => isOn(s.lateReturnsOn);

export type ConflictOrder = { orderId: number; status: string; eventDate: string; pickupDate: string | null; qty: number };
/** A254 / A255: a day where an item is booked beyond what it owns, and the orders that hold it that day. */
export type Overbooked = { productId: number; name: string; day: string; booked: number; owned: number; orders: ConflictOrder[] };
/** A253: a day where the same unit must come back and go out again (pickups that morning plus deliveries > owned). */
export type CloseTurnaround = { productId: number; name: string; day: string; owned: number; pickingUp: ConflictOrder[]; goingOut: ConflictOrder[] };
/** A335: an order still out with the customer after its pickup day. */
export type LateReturn = { orderId: number; eventDate: string; pickupDate: string; daysLate: number; items: string[] };

/** The active bookings of the given items touching the days from..to (the same orders the stock count reads). */
async function activeOrderLines(from: string, to: string, productIds: number[]): Promise<(ConflictOrder & { productId: number })[]> {
  if (!productIds.length) return [];
  const res = await db.execute(sql`
    SELECT o.id AS order_id, o.status AS status, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date,
           oi.product_id AS product_id, SUM(oi.qty)::int AS qty
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE ${ACTIVE_ORDER_SQL}
      AND o.event_date <= ${to}::date
      AND greatest(o.pickup_date, o.event_date) >= ${from}::date
      AND oi.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 1`);
  return (res.rows as { order_id: number; status: string; event_date: string; pickup_date: string | null; product_id: number; qty: number }[]).map((r) => ({
    orderId: Number(r.order_id),
    status: r.status,
    eventDate: r.event_date,
    pickupDate: r.pickup_date,
    productId: Number(r.product_id),
    qty: Number(r.qty),
  }));
}

/** Whether a booking holds its unit on `day` (its delivery day and every day before its pickup day). */
const holdsOn = (o: { eventDate: string; pickupDate: string | null }, day: string) => day === o.eventDate || (day > o.eventDate && !!o.pickupDate && day < o.pickupDate);
const strip = ({ orderId, status, eventDate, pickupDate, qty }: ConflictOrder): ConflictOrder => ({ orderId, status, eventDate, pickupDate, qty });

/**
 * A253 / A254 / A255: every conflict in the next `days` days (default 60), soonest first. Counts come from the same
 * stock count the bookings use (getUsage), so a day listed here is a day the booking check would also see as short.
 */
export async function stockConflicts(today: string, days = 60): Promise<{ overbooked: Overbooked[]; close: CloseTurnaround[] }> {
  const to = addDays(today, days - 1);
  const products = await db.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.active, true)).orderBy(asc(schema.products.name));
  const usage = await getUsage(today, to);
  const lines = await activeOrderLines(today, to, products.map((p) => p.id));
  const overbooked: Overbooked[] = [];
  const close: CloseTurnaround[] = [];
  for (const p of products) {
    const own = lines.filter((l) => l.productId === p.id);
    for (let i = 0; i < days; i++) {
      const day = addDays(today, i);
      const used = usedOn(usage, p.id, day);
      if (used > p.quantity) {
        overbooked.push({ productId: p.id, name: p.name, day, booked: used, owned: p.quantity, orders: own.filter((o) => holdsOn(o, day)).map(strip) });
        continue;
      }
      const pickups = usage.get(p.id)?.get(day)?.pickup ?? 0;
      const pickupHeld = usage.get(p.id)?.get(day)?.pickupHeld ?? 0; // WF-19 On: already inside `used`
      const goingOut = usage.get(p.id)?.get(day)?.event ?? 0;
      if (pickups > 0 && goingOut > 0 && used - pickupHeld + pickups > p.quantity) {
        close.push({
          productId: p.id,
          name: p.name,
          day,
          owned: p.quantity,
          pickingUp: own.filter((o) => o.pickupDate === day && o.eventDate < day).map(strip),
          goingOut: own.filter((o) => o.eventDate === day).map(strip),
        });
      }
    }
  }
  return { overbooked, close };
}

/** A335: orders still marked Delivered after their pickup day, the most overdue first. */
export async function lateReturns(today: string): Promise<LateReturn[]> {
  const rows = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate })
    .from(schema.orders)
    .where(and(eq(schema.orders.status, "DELIVERED"), lt(schema.orders.pickupDate, today)))
    .orderBy(asc(schema.orders.pickupDate), asc(schema.orders.id));
  if (!rows.length) return [];
  const items = await db
    .select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, name: schema.products.name })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(sql`${schema.orderItems.orderId} IN (${sql.join(rows.map((r) => sql`${r.id}`), sql`, `)})`);
  const dayMs = 86_400_000;
  return rows
    .filter((r) => r.pickupDate)
    .map((r) => ({
      orderId: r.id,
      eventDate: r.eventDate,
      pickupDate: r.pickupDate!,
      daysLate: Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${r.pickupDate}T12:00:00Z`)) / dayMs),
      items: items.filter((i) => i.orderId === r.id).map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)),
    }));
}
