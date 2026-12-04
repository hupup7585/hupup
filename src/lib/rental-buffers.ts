import { sql } from "drizzle-orm";
import { ACTIVE_ORDER_SQL, pickupDayCounted, type Usage, type UsageMap } from "@/lib/availability";
import { addDays } from "@/lib/dates";
import { anyBufferDays, beforeDaysOf, bufferDaysOf, orderBufferDays, parseRentalBufferDays, MAX_BUFFER_DAYS, type RentalBufferDays } from "@/lib/rental-buffer-days";

export { parseRentalBufferDays, rentalBufferDaysRule, bufferDaysOf, beforeDaysOf, orderBufferDays, type RentalBufferDays } from "@/lib/rental-buffer-days";

/*
 * New plan Main, CR-7 (Complete Rental p7; plan item 10): cleaning or turnaround days after pickup. Owner switch
 * rentalBuffersOn (Off to start = nothing changes anywhere) and the setting rentalBufferDays (an item's product id, or
 * "c:<category id>" for a whole category, to N days; see rental-buffer-days.ts).
 *
 * With it On, a unit picked up on day D stays unavailable from D through D+N for that item. (Without buffers the
 * pickup day itself is free, Nov 24, 2026; with N buffer days the pickup day and the N days after it are held.)
 * getUsage counts those days like a booking's days in between (added to `between`, marked `buffer`), so every check
 * that reads getUsage sees them: stock groups, laser pools, the calendar, the locked booking step. checkBookable also
 * checks a new booking's own buffer days, so it can never run into a booking already made after it.
 *
 * Separate from spare units kept back every day and from dated stock blocks: those are not bookings, so nothing here
 * counts them, and they count nothing of this. Buffers follow an item's own bookings only (an accessory taken by
 * another item, WF-16, follows that booking's days, without the accessory's buffer).
 */

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

const isOn = (v: unknown) => v === true || v === "true";

/** The buffer days in effect, read through the caller's connection: null while rentalBuffersOn is Off or none is set. */
export async function rentalBuffersInEffect(exec: Exec): Promise<RentalBufferDays | null> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('rentalBuffersOn', 'rentalBufferDays')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  if (!isOn(v.get("rentalBuffersOn"))) return null;
  const b = parseRentalBufferDays(v.get("rentalBufferDays"));
  return anyBufferDays(b) ? b : null;
}

/** One item's buffer days now (0 while the switch is Off). */
export async function bufferDaysFor(exec: Exec, productId: number): Promise<number> {
  const b = await rentalBuffersInEffect(exec);
  if (!b) return 0;
  const p = (await exec.execute(sql`SELECT category_id FROM products WHERE id = ${productId}`)).rows[0] as { category_id: number | null } | undefined;
  return bufferDaysOf(b, productId, p?.category_id === null || p?.category_id === undefined ? null : Number(p.category_id));
}

/** A256: one item's buffer days before its delivery day now ("b:" entries; 0 while rentalBuffersOn is Off). */
export async function beforeDaysFor(exec: Exec, productId: number): Promise<number> {
  const b = await rentalBuffersInEffect(exec);
  if (!b) return 0;
  const p = (await exec.execute(sql`SELECT category_id FROM products WHERE id = ${productId}`)).rows[0] as { category_id: number | null } | undefined;
  return beforeDaysOf(b, productId, p?.category_id === null || p?.category_id === undefined ? null : Number(p.category_id));
}

/** A257: whether one order's own buffer days count (switch orderBufferDaysOn, Off to start), read through the caller's connection. */
export async function orderBuffersOn(exec: Exec): Promise<boolean> {
  const r = await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'orderBufferDaysOn'`);
  return isOn((r.rows[0] as { value?: unknown } | undefined)?.value);
}

/**
 * getUsage step: each active booking of an item with buffer days holds its units on its pickup day and the N days
 * after it (never on its delivery day twice: a booking picked up the same day starts its buffer the next day).
 * Main proof 4: "b:" days (A256) hold the units on the N days before its delivery day, and an order's own buffer days
 * (A257, orderBufferDaysOn) are used when they are more than the item's. Nothing at all while both switches are Off.
 */
export async function addRentalBuffers(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const b = await rentalBuffersInEffect(exec);
  const perOrder = await orderBuffersOn(exec);
  if (!b && !perOrder) return;
  const pickupCounts = pickupDayCounted(map);
  const productFilter = productIds && productIds.length ? sql`AND oi.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  // only orders that carry their own buffer days while only the per-order switch is on
  const orderFilter = b ? sql`` : sql`AND (o.event_details ? 'bufferBeforeDays' OR o.event_details ? 'bufferAfterDays')`;
  const res = await exec.execute(sql`
    SELECT oi.product_id AS product_id, p.category_id AS category_id, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date,
           ${perOrder ? sql`o.event_details` : sql`NULL::jsonb`} AS details, SUM(oi.qty)::int AS qty
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    WHERE ${ACTIVE_ORDER_SQL}
      AND (o.pickup_date BETWEEN ${addDays(fromISO, -MAX_BUFFER_DAYS)}::date AND ${toISO}::date
           OR o.event_date BETWEEN ${fromISO}::date AND ${addDays(toISO, MAX_BUFFER_DAYS)}::date)
      ${productFilter}
      ${orderFilter}
    GROUP BY 1, 2, 3, 4, 5`);
  const add = (id: number, d: string, qty: number) => {
    const byDay = map.get(id) ?? new Map<string, Usage>();
    const u = byDay.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
    u.between = (u.between ?? 0) + qty;
    u.buffer = (u.buffer ?? 0) + qty;
    byDay.set(d, u);
    map.set(id, byDay);
  };
  for (const r of res.rows as { product_id: number; category_id: number | null; event_date: string; pickup_date: string | null; details: unknown; qty: number }[]) {
    const id = Number(r.product_id);
    const cat = r.category_id === null ? null : Number(r.category_id);
    const own = perOrder ? orderBufferDays(r.details) : { before: 0, after: 0 };
    const n = Math.max(b ? bufferDaysOf(b, id, cat) : 0, own.after);
    const before = Math.max(b ? beforeDaysOf(b, id, cat) : 0, own.before);
    // A256: the days before delivery
    for (let d = addDays(r.event_date, -before); before > 0 && d < r.event_date; d = addDays(d, 1)) if (d >= fromISO && d <= toISO) add(id, d, Number(r.qty));
    if (n <= 0 || !r.pickup_date) continue;
    // WF-19 (blockPickupDay On): the booking itself already holds its pickup day, so the buffer starts the day after
    // (the unit is out through pickup + N either way, never counted twice)
    const start = r.pickup_date > r.event_date ? (pickupCounts ? addDays(r.pickup_date, 1) : r.pickup_date) : addDays(r.event_date, 1);
    const end = addDays(r.pickup_date, n);
    for (let d = start < fromISO ? fromISO : start; d <= end && d <= toISO; d = addDays(d, 1)) add(id, d, Number(r.qty));
  }
}
