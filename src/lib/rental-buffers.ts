import { sql } from "drizzle-orm";
import { ACTIVE_ORDER_SQL, pickupDayCounted, type Usage, type UsageMap } from "@/lib/availability";
import { addDays } from "@/lib/dates";
import { anyBufferDays, bufferDaysOf, parseRentalBufferDays, parseBeforeBufferDays, beforeDaysOf, orderBufferDays, MAX_BUFFER_DAYS, type RentalBufferDays, type BeforeBufferDays } from "@/lib/rental-buffer-days";

export { parseRentalBufferDays, rentalBufferDaysRule, bufferDaysOf, parseBeforeBufferDays, beforeBufferDaysRule, beforeDaysOf, orderBufferDays, type RentalBufferDays } from "@/lib/rental-buffer-days";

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

/**
 * getUsage step: each active booking of an item with buffer days holds its units on its pickup day and the N days
 * after it (never on its delivery day twice: a booking picked up the same day starts its buffer the next day).
 * Nothing at all while the switch is Off.
 */
export async function addRentalBuffers(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const b = await rentalBuffersInEffect(exec);
  if (!b) return;
  const pickupCounts = pickupDayCounted(map);
  const productFilter = productIds && productIds.length ? sql`AND oi.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const res = await exec.execute(sql`
    SELECT oi.product_id AS product_id, p.category_id AS category_id, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date,
           SUM(oi.qty)::int AS qty
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    WHERE ${ACTIVE_ORDER_SQL}
      AND o.pickup_date BETWEEN ${addDays(fromISO, -MAX_BUFFER_DAYS)}::date AND ${toISO}::date
      ${productFilter}
    GROUP BY 1, 2, 3, 4`);
  for (const r of res.rows as { product_id: number; category_id: number | null; event_date: string; pickup_date: string | null; qty: number }[]) {
    const id = Number(r.product_id);
    const n = bufferDaysOf(b, id, r.category_id === null ? null : Number(r.category_id));
    if (n <= 0 || !r.pickup_date) continue;
    // WF-19 (blockPickupDay On): the booking itself already holds its pickup day, so the buffer starts the day after
    // (the unit is out through pickup + N either way, never counted twice)
    const start = r.pickup_date > r.event_date ? (pickupCounts ? addDays(r.pickup_date, 1) : r.pickup_date) : addDays(r.event_date, 1);
    const end = addDays(r.pickup_date, n);
    for (let d = start < fromISO ? fromISO : start; d <= end && d <= toISO; d = addDays(d, 1)) {
      const byDay = map.get(id) ?? new Map<string, Usage>();
      const u = byDay.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
      u.between = (u.between ?? 0) + Number(r.qty);
      u.buffer = (u.buffer ?? 0) + Number(r.qty);
      byDay.set(d, u);
      map.set(id, byDay);
    }
  }
}

/*
 * Main proof CR-B41 (Complete Rental p6 §5.1; checklist A257, A258): buffers before the event (setup or travel), for
 * every item ("all"), a category or an item (setting rentalBufferBeforeDays), and one order's own buffer days before
 * and after (its event details: bufferBeforeDays, bufferAfterDays, set by staff through setOrderBuffers). Owner switch
 * orderBuffersOn, Off to start: nothing is read and the usage map is unchanged (today).
 *
 * - Before: a booking holds its units on the N days before its event day. An order's own number wins over the item's.
 * - After: an order's own number is the days after pickup that order holds its units; when the item already has more
 *   cleaning days (CR-7, rentalBuffersOn), the item's days stand (never counted twice, never shortened).
 */
export async function orderBuffersOn(exec: Exec): Promise<BeforeBufferDays | null> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('orderBuffersOn', 'rentalBufferBeforeDays')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  if (!isOn(v.get("orderBuffersOn"))) return null;
  return parseBeforeBufferDays(v.get("rentalBufferBeforeDays"));
}

/** One item's days before the event now (0 while orderBuffersOn is Off); for a new booking's own check. */
export async function beforeDaysFor(exec: Exec, productId: number): Promise<number> {
  const b = await orderBuffersOn(exec);
  if (!b) return 0;
  const p = (await exec.execute(sql`SELECT category_id FROM products WHERE id = ${productId}`)).rows[0] as { category_id: number | null } | undefined;
  return beforeDaysOf(b, productId, p?.category_id === null || p?.category_id === undefined ? null : Number(p.category_id));
}

/** getUsage step for CR-B41: the days before each event, and each order's own days after pickup. Nothing while Off. */
export async function addOrderBuffers(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const before = await orderBuffersOn(exec);
  if (!before) return;
  const after = await rentalBuffersInEffect(exec);
  const pickupCounts = pickupDayCounted(map);
  const productFilter = productIds && productIds.length ? sql`AND oi.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const res = await exec.execute(sql`
    SELECT oi.product_id AS product_id, p.category_id AS category_id, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date,
           o.event_details->>'bufferBeforeDays' AS bb, o.event_details->>'bufferAfterDays' AS ba, SUM(oi.qty)::int AS qty
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    WHERE ${ACTIVE_ORDER_SQL}
      AND o.event_date <= ${addDays(toISO, MAX_BUFFER_DAYS)}::date
      AND coalesce(o.pickup_date, o.event_date) >= ${addDays(fromISO, -MAX_BUFFER_DAYS)}::date
      ${productFilter}
    GROUP BY 1, 2, 3, 4, 5, 6`);
  const add = (id: number, from: string, to: string, qty: number) => {
    for (let d = from < fromISO ? fromISO : from; d <= to && d <= toISO; d = addDays(d, 1)) {
      const byDay = map.get(id) ?? new Map<string, Usage>();
      const u = byDay.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
      u.between = (u.between ?? 0) + qty;
      u.buffer = (u.buffer ?? 0) + qty;
      byDay.set(d, u);
      map.set(id, byDay);
    }
  };
  for (const r of res.rows as { product_id: number; category_id: number | null; event_date: string; pickup_date: string | null; bb: string | null; ba: string | null; qty: number }[]) {
    const id = Number(r.product_id);
    const cat = r.category_id === null ? null : Number(r.category_id);
    const own = orderBufferDays({ bufferBeforeDays: r.bb ?? undefined, bufferAfterDays: r.ba ?? undefined });
    const b = own.before ?? beforeDaysOf(before, id, cat);
    if (b > 0) add(id, addDays(r.event_date, -b), addDays(r.event_date, -1), Number(r.qty));
    if (own.after !== null && own.after > 0) {
      const pickup = r.pickup_date ?? addDays(r.event_date, 1);
      const itemAfter = after ? bufferDaysOf(after, id, cat) : 0;
      const start = pickup > r.event_date ? (pickupCounts ? addDays(pickup, 1) : pickup) : addDays(r.event_date, 1);
      const from = itemAfter > 0 ? (addDays(pickup, itemAfter + 1) > start ? addDays(pickup, itemAfter + 1) : start) : start;
      add(id, from, addDays(pickup, own.after), Number(r.qty));
    }
  }
}
