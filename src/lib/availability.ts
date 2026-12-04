import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { getSettings } from "@/lib/settings";
import { calendarDefaults, nextOpenDay, type CalendarSettings } from "@/lib/jewish-calendar";
import { holidayFridayPickup, type HolidaySettings } from "@/lib/holiday-rentals";

/**
 * Inventory rule (Abraham, Nov 8, 2026; changed Nov 24, 2026, 11:11 PM): bookings are whole rental days. A rented unit
 * is OUT on its delivery day (delivered 9:00 AM to 12:00 PM) and on every day strictly between delivery and pickup.
 * The pickup day itself is FREE for a new booking (Abraham, Nov 24, 2026: pickups are out the door by 9:00 AM and
 * deliveries start at 9:00 AM, so the unit picked up that morning can go out again the same day).
 * There is no pickup on Shabbes or Yom Tov, so a Friday booking is picked up Sunday and holds Friday and Shabbes; the
 * unit is free for Sunday. A Chanukah or Chol Hamoed Friday rental picked up Saturday night holds Shabbes; free Sunday.
 * A booking for day D needs a free unit on D and on every day strictly between D and its pickup day.
 * The pickup day is still counted (kind "pickup") so the drivers see it, but it never lowers the bookable count.
 *
 * WF-19 switch blockPickupDay (Off to start = exactly the rule above). It reverses Abraham's Nov 24 rule ONLY while On:
 * the pickup day then also counts against stock, on every channel (New Booking, the calendar, the phone, the website,
 * POS). getUsage reads the switch through the caller's connection (a locked booking step sees the same value), adds
 * each booking's pickup-day units to `between` (still listed as `pickup` for the drivers, marked `pickupHeld`), and
 * marks the map (pickupDayCounted), so bookableQty, checkBookable, the accessory, package and buffer layers check and
 * count through the pickup day without reading anything else. lastHeldDay stays the day before pickup (display).
 *
 * Orders that occupy inventory:
 *  - CONFIRMED, DELIVERED, NEEDS_ATTENTION      always (a late payment keeps its claim while staff sort it out)
 *  - HOLD, PENDING_PAYMENT                      while hold_expires_at is in the future (or null)
 *  - ON_HOLD (staff hold, Nov 26, 2026)          while hold_expires_at is in the future (it always has an end)
 * PICKED_UP and CANCELLED free the unit.
 */
// Deep check Nov 29 14:58 V43: a booking waiting for the rest of its payment with money already on it (a partial card
// payment staff chose) always holds its units, whatever its hold time says, the same as Needs attention did before
export const ACTIVE_ORDER_SQL = sql`(
  o.status IN ('CONFIRMED','DELIVERED','NEEDS_ATTENTION')
  OR (o.status = 'PENDING_PAYMENT' AND o.paid_cents > 0)
  OR (o.status IN ('HOLD','PENDING_PAYMENT') AND (o.hold_expires_at IS NULL OR o.hold_expires_at > now()))
  OR (o.status = 'ON_HOLD' AND o.hold_expires_at > now())
)`;

export type Usage = {
  /** units out because the event (delivery) is that day */
  event: number;
  /** units picked up that morning (shown for the drivers; NOT counted against stock, Nov 24, 2026) */
  pickup: number;
  /** units still out on a day strictly between their event day and their pickup day (counted) */
  between?: number;
  /** units in a HOLD (live phone cart) */
  held: number;
  /** WF-16: units of this accessory taken by bookings of items that need it, already included in `event` / `between`;
   *  only while accessoryStockCheck is on */
  accessory?: number;
  /** CR-7: units held for cleaning or turnaround after their pickup, already included in `between`; only while
   *  rentalBuffersOn is on */
  buffer?: number;
  /** CR-2: units of this item taken by bookings of packages that contain it, already included in `event` / `between`;
   *  only while packagesOn is on */
  package?: number;
  /** WF-19: units picked up that day that still count against stock, already included in `between`; only while
   *  blockPickupDay is on */
  pickupHeld?: number;
  /** Admin idea #10: the item is closed for the season that day (every unit counted out, already included in
   *  `between`); only while seasonRulesOn is on */
  season?: boolean;
};

export type UsageMap = Map<number, Map<string, Usage>>; // productId -> day -> usage

type Executor = { execute: typeof db.execute };

// WF-19: the maps built by getUsage while blockPickupDay was On (the pickup day counts against stock)
const PICKUP_COUNTED = new WeakSet<UsageMap>();
const isOnValue = (v: unknown) => v === true || v === "true";

/** WF-19: true when this usage was counted with blockPickupDay On (its pickup days count against stock). */
export function pickupDayCounted(usage: UsageMap): boolean {
  return PICKUP_COUNTED.has(usage);
}

/** A copy of a usage map (its days are shared) that keeps the WF-19 mark. */
export function copyUsage(usage: UsageMap): UsageMap {
  const out: UsageMap = new Map(usage);
  if (PICKUP_COUNTED.has(usage)) PICKUP_COUNTED.add(out);
  return out;
}

/**
 * The last day a booking counts against stock: its pickup day while blockPickupDay is On (WF-19, read from the usage),
 * otherwise the day before pickup (lastHeldDay, Abraham's Nov 24 rule).
 */
export function lastCountedDay(usage: UsageMap, eventDate: string, pickupDate: string | null | undefined): string {
  return pickupDayCounted(usage) && pickupDate && pickupDate > eventDate ? pickupDate : lastHeldDay(eventDate, pickupDate);
}

export async function getUsage(
  fromISO: string,
  toISO: string,
  productIds?: number[],
  exec: Executor = db,
): Promise<UsageMap> {
  // Q18 (Abraham, Dec 1, 2026, 10:58 PM ET): payment links sent before the Shabbos cut-off keep their items held through
  // Shabbos and its reopen window, before any stock is counted (a quick time check outside that time; never in a
  // transaction, which passes its own exec)
  if (exec === db) await (await import("@/lib/payments-closed")).holdSentLinksOverShabbes().catch((e) => console.error("[hold over Shabbos]", e));
  // The stock switches read here, in one statement through the same connection (WF-5-4 spare units; WF-19 pickup day)
  const bufRows = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('stockBufferOn', 'stockBuffers', 'blockPickupDay')`)).rows as { key: string; value: unknown }[];
  const bufOn = bufRows.some((r) => r.key === "stockBufferOn" && isOnValue(r.value));
  // WF-19 (blockPickupDay, Off = Abraham's Nov 24 rule, the pickup day is free): On = the pickup day counts too
  const pickupCounts = bufRows.some((r) => r.key === "blockPickupDay" && isOnValue(r.value));
  const productFilter =
    productIds && productIds.length
      ? sql`AND oi.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})`
      : sql``;
  const res = await exec.execute(sql`
    SELECT oi.product_id AS product_id,
           d.day::text AS day,
           d.kind AS kind,
           SUM(oi.qty)::int AS qty,
           SUM(CASE WHEN o.status = 'HOLD' THEN oi.qty ELSE 0 END)::int AS held
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    -- every day from delivery through pickup; the pickup day is listed (for the drivers) but does not hold the unit
    CROSS JOIN LATERAL (
      SELECT g::date AS day,
             CASE WHEN g::date = o.event_date THEN 'event' WHEN g::date = o.pickup_date THEN 'pickup' ELSE 'between' END AS kind
      FROM generate_series(o.event_date::timestamp, greatest(o.pickup_date, o.event_date)::timestamp, interval '1 day') AS g
    ) AS d
    WHERE ${ACTIVE_ORDER_SQL}
      AND d.day BETWEEN ${fromISO}::date AND ${toISO}::date
      ${productFilter}
    GROUP BY 1, 2, 3
  `);
  const map: UsageMap = new Map();
  if (pickupCounts) PICKUP_COUNTED.add(map);
  for (const r of res.rows as { product_id: number; day: string; kind: string; qty: number; held: number }[]) {
    const byDay = map.get(r.product_id) ?? new Map<string, Usage>();
    const u = byDay.get(r.day) ?? { event: 0, pickup: 0, between: 0, held: 0 };
    if (r.kind === "event") u.event += r.qty;
    else if (r.kind === "pickup") {
      u.pickup += r.qty;
      // WF-19 On: the pickup day holds the unit too (still listed as a pickup for the drivers)
      if (pickupCounts) {
        u.between = (u.between ?? 0) + r.qty;
        u.pickupHeld = (u.pickupHeld ?? 0) + r.qty;
      }
    } else u.between = (u.between ?? 0) + r.qty;
    // a HOLD counts as held only on the days it holds the unit (not its pickup day, unless WF-19 is On)
    if (r.kind !== "pickup" || pickupCounts) u.held += r.held;
    byDay.set(r.day, u);
    map.set(r.product_id, byDay);
  }
  // New plan (Website-First p.6, Dec 3, 2026): units the Owner blocked for a range of days (repair, maintenance, private
  // use) count as out on every blocked day, only while the switch stockBlocksOn is on (default Off = as today). Read
  // through the same connection, so a locked booking step sees the same blocks.
  const blockFilter =
    productIds && productIds.length
      ? sql`AND b.product_id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})`
      : sql``;
  const blocks = await exec.execute(sql`
    SELECT b.product_id AS product_id, g::date::text AS day, SUM(b.qty)::int AS qty
    FROM stock_blocks b
    CROSS JOIN LATERAL generate_series(greatest(b.from_date, ${fromISO}::date)::timestamp, least(b.to_date, ${toISO}::date)::timestamp, interval '1 day') AS g
    WHERE b.ended_at IS NULL
      AND b.from_date <= ${toISO}::date AND b.to_date >= ${fromISO}::date
      AND EXISTS (SELECT 1 FROM app_settings WHERE key = 'stockBlocksOn' AND value IN ('true'::jsonb, '"true"'::jsonb))
      ${blockFilter}
    GROUP BY 1, 2
  `);
  for (const r of blocks.rows as { product_id: number; day: string; qty: number }[]) {
    const id = Number(r.product_id);
    const byDay = map.get(id) ?? new Map<string, Usage>();
    const u = byDay.get(r.day) ?? { event: 0, pickup: 0, between: 0, held: 0 };
    u.between = (u.between ?? 0) + Number(r.qty);
    byDay.set(r.day, u);
    map.set(id, byDay);
  }
  // New plan WF-5-4 (Website-First p.6, Dec 3, 2026): spare units the Owner keeps back per item ("keep back N units"),
  // out on every day, on every channel, only while the switch stockBufferOn is on (default Off, buffer 0 = as today)
  if (bufOn) {
    const buffers = parseStockBuffers(bufRows.find((r) => r.key === "stockBuffers")?.value);
    for (const [id, n] of buffers) {
      if (productIds && productIds.length && !productIds.includes(id)) continue;
      const byDay = map.get(id) ?? new Map<string, Usage>();
      for (let d = fromISO; d <= toISO; d = addDays(d, 1)) {
        const u = byDay.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
        u.between = (u.between ?? 0) + n;
        byDay.set(d, u);
      }
      map.set(id, byDay);
    }
  }
  // WF-16 (accessoryStockCheck, Off = nothing read, the map is unchanged): accessories taken by the items that need them
  await (await import("@/lib/accessory-stock")).addAccessoryUse(map, fromISO, toISO, productIds, exec);
  // CR-2 (packagesOn, Off = nothing read, the map is unchanged): the items inside the packages booked
  await (await import("@/lib/packages")).addPackageUse(map, fromISO, toISO, productIds, exec);
  // CR-7 (rentalBuffersOn, Off = nothing read, the map is unchanged): cleaning or turnaround days after each pickup
  await (await import("@/lib/rental-buffers")).addRentalBuffers(map, fromISO, toISO, productIds, exec);
  // Admin idea #10 (seasonRulesOn, Off = nothing read, the map is unchanged): items closed for the season
  await (await import("@/lib/season-rules")).addSeasonClosures(map, fromISO, toISO, productIds, exec);
  return map;
}

/** The spare units kept back per item: one "item ID: units" per line (setting stockBuffers). Bad lines are skipped. */
export function parseStockBuffers(value: unknown): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of String(value ?? "").split(/\n|,/)) {
    const m = /^\s*(\d+)\s*[:=]\s*(\d+)\s*$/.exec(line);
    if (m && Number(m[2]) > 0) out.set(Number(m[1]), Math.min(1000, Number(m[2])));
  }
  return out;
}

/** Units that hold this day: delivered that day, or out on a day between delivery and pickup. Pickup-day units do not count. */
export function usedOn(usage: UsageMap, productId: number, day: string): number {
  const u = usage.get(productId)?.get(day);
  return u ? u.event + (u.between ?? 0) : 0;
}

/** The last day a booking holds its unit: the day before pickup (the event day itself when pickup is the next day or unset). */
export function lastHeldDay(eventDate: string, pickupDate: string | null | undefined): string {
  return pickupDate && pickupDate > eventDate ? addDays(pickupDate, -1) : eventDate;
}

/** Units free on a single calendar day. */
export function freeOnDay(quantity: number, usage: UsageMap, productId: number, day: string): number {
  return Math.max(0, quantity - usedOn(usage, productId, day));
}

/**
 * Pickup day for an event: the next day, or, when that day is Shabbes / Yom Tov / another closed day, the next open
 * day (Jewish calendar settings). The unit stays out until then, so it can't be double-booked in between.
 */
export function pickupDateFor(eventDate: string, cal: CalendarSettings = calendarDefaults()): string {
  // Chanukah and Chol Hamoed (Abraham, Nov 18, 2026): a Friday rental is picked up Saturday night, 1 hour after Shabbes
  const holidayFriday = holidayFridayPickup(eventDate, cal as unknown as HolidaySettings);
  if (holidayFriday) return holidayFriday;
  return nextOpenDay(addDays(eventDate, 1), cal);
}

/**
 * Units that can be booked for an event on `eventDate`: free on the event day and on every day strictly between it
 * and the pickup day (Nov 24, 2026: the pickup day itself is not checked; a one-day rental checks only its event day).
 * WF-19: while blockPickupDay is On (the usage says so) the pickup day is checked too.
 */
export function bookableQty(quantity: number, usage: UsageMap, productId: number, eventDate: string, pickupDate: string = addDays(eventDate, 1)): number {
  let free = quantity;
  const last = lastCountedDay(usage, eventDate, pickupDate);
  for (let d = eventDate; d <= last; d = addDays(d, 1)) free = Math.min(free, freeOnDay(quantity, usage, productId, d));
  return free;
}

/** The items that share this item's unit (its stock group), itself included; just itself when it has no group. */
export async function stockGroupIds(productId: number, exec: Executor = db): Promise<number[]> {
  const r = await exec.execute(sql`
    SELECT p2.id FROM products p1 JOIN products p2 ON p2.stock_group = p1.stock_group
    WHERE p1.id = ${productId} AND p1.stock_group IS NOT NULL`);
  const ids = (r.rows as { id: number }[]).map((x) => Number(x.id));
  return ids.length ? ids : [productId];
}

/*
 * Shared laser tag stock (Hark for Abraham, Nov 24, 2026). The real stock is pools: 1 inflatable maze, a number of
 * six-packs and a number of four-packs of laser guns. Every laser item takes from its pools:
 *   maze with 6 guns = maze + six-pack; maze with 4 guns = maze + four-pack; only 6 guns / additional 6-pack = six-pack;
 *   only 4 guns / additional 4-pack = four-pack.
 * An item's pools come from its name in a laser category ("maze", "6", "4"); nothing is hard-coded. A pool's size is the
 * Admin Catalog quantity of the items that use only that pool (six-pack items 6, four-pack items 7); the maze pool is the
 * maze items' quantity (1). An item is free on a day when every one of its pools has one left.
 */
export type LaserPool = "maze" | "six" | "four";
export function laserPoolsFor(name: string, category: string): LaserPool[] {
  if (!/laser/i.test(category)) return [];
  const pools: LaserPool[] = [];
  if (/maze/i.test(name)) pools.push("maze");
  if (/(^|\D)6(\D|$)|\bsix\b/i.test(name)) pools.push("six");
  else if (/(^|\D)4(\D|$)|\bfour\b/i.test(name)) pools.push("four");
  return pools;
}
export type LaserPoolInfo = { items: Map<number, { quantity: number; pools: LaserPool[]; active?: boolean }>; sizes: Record<LaserPool, number> };

export async function laserPoolInfo(exec: Executor = db): Promise<LaserPoolInfo> {
  // Admin handoff Phase 4 (Nov 27, 2026): Catalog > Item types when the Owner set them; otherwise the names, as before.
  // Read through the same connection (exec), so a locked booking step sees the same types.
  const { parseItemTypes, categoryKind, laserRole, LASER_ROLE_POOLS } = await import("@/lib/item-types");
  const raw = ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'itemTypes' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  const types = parseItemTypes(raw);
  const anySet = Object.keys(types.categories).length + Object.keys(types.products).length > 0;
  const r = await exec.execute(sql`
    SELECT p.id, p.name, p.quantity, p.active, coalesce(c.name, '') AS cat, c.id AS cat_id FROM products p LEFT JOIN categories c ON c.id = p.category_id
    ${anySet ? sql`` : sql`WHERE c.name ~* 'laser'`}`);
  const items = new Map<number, { quantity: number; pools: LaserPool[]; active: boolean }>();
  for (const x of r.rows as { id: number; name: string; quantity: number; active: boolean; cat: string; cat_id: number | null }[]) {
    let pools: LaserPool[];
    if (!anySet) pools = laserPoolsFor(x.name, x.cat);
    else {
      const kind = x.cat_id === null ? "other" : categoryKind({ id: Number(x.cat_id), name: x.cat }, types);
      pools = kind === "laser_tag" || kind === "laser_addons" ? [...LASER_ROLE_POOLS[laserRole({ id: Number(x.id), name: x.name }, kind, types)]] : [];
    }
    if (pools.length) items.set(Number(x.id), { quantity: Number(x.quantity), pools, active: Boolean(x.active) });
  }
  // a pool's size comes from the active items (an item switched off in Admin does not set it; its bookings still count)
  const sizeOf = (pool: LaserPool) => {
    const live = [...items.values()].filter((i) => i.active);
    const only = live.filter((i) => i.pools.length === 1 && i.pools[0] === pool);
    const any = live.filter((i) => i.pools.includes(pool));
    return Math.max(0, ...(only.length ? only : any).map((i) => i.quantity));
  };
  return { items, sizes: { maze: sizeOf("maze"), six: sizeOf("six"), four: sizeOf("four") } };
}

/** Turn each laser item's own use into its pools' use: what is left for it is what its emptiest pool has left. */
export function applyLaserPools(usage: UsageMap, info: LaserPoolInfo): void {
  if (!info.items.size) return;
  const days = new Set<string>();
  for (const id of info.items.keys()) for (const d of usage.get(id)?.keys() ?? []) days.add(d);
  const original = new Map([...info.items.keys()].map((id) => [id, usage.get(id)]));
  const usedIn = (pool: LaserPool, day: string) => {
    let n = 0;
    for (const [id, it] of info.items) if (it.pools.includes(pool)) {
      const u = original.get(id)?.get(day);
      if (u) n += u.event + (u.between ?? 0); // the pickup day frees the pool too (Nov 24, 2026)
    }
    return n;
  };
  for (const [id, it] of info.items) {
    const byDay = new Map<string, Usage>();
    for (const day of days) {
      const left = Math.min(...it.pools.map((pool) => info.sizes[pool] - usedIn(pool, day)));
      const used = Math.max(0, it.quantity - Math.max(0, left));
      byDay.set(day, { event: used, pickup: original.get(id)?.get(day)?.pickup ?? 0, between: 0, held: original.get(id)?.get(day)?.held ?? 0 });
    }
    usage.set(id, byDay);
  }
}

/**
 * Bookable units for one product on one event date (fresh DB read). Pass `pickupDate` when inside a transaction.
 * Items in a stock group share their units (Abraham, Nov 17, 2026: one maze for both maze items), so a booking of
 * any of them counts against all of them.
 */
export async function checkBookable(productId: number, quantity: number, eventDate: string, exec: Executor = db, pickupDate?: string, opts: { block?: boolean } = {}) {
  const pickup = pickupDate ?? pickupDateFor(eventDate, await getSettings());
  // CR-7 (rentalBuffersOn, Off = 0 days): the new booking's own buffer days after its pickup must be free too. A stock
  // block (opts.block, Main's audit Dec 3) has no cleaning days and needs no accessories: only its own days are checked.
  const bufferDays = opts.block ? 0 : await (await import("@/lib/rental-buffers")).bufferDaysFor(exec, productId);
  // Main proof 4, A256 ("b:" entries in the same list, rentalBuffersOn; none = 0): the days before its delivery too
  const beforeDays = opts.block ? 0 : await (await import("@/lib/rental-buffers")).beforeDaysFor(exec, productId);
  const usage = await sharedUsage(productId, beforeDays > 0 ? addDays(eventDate, -beforeDays) : eventDate, bufferDays > 0 ? addDays(pickup, bufferDays) : pickup, exec);
  // WF-19: a stock block has no pickup day (`pickup` is the day after it ends), so it checks only its own days: a plain
  // copy of the usage (without the blockPickupDay mark) keeps bookableQty to the days before `pickup`
  let free = bookableQty(quantity, opts.block ? new Map(usage) : usage, productId, eventDate, pickup);
  if (bufferDays > 0) for (let d = pickup > eventDate ? pickup : addDays(eventDate, 1); d <= addDays(pickup, bufferDays); d = addDays(d, 1)) free = Math.min(free, freeOnDay(quantity, usage, productId, d));
  if (beforeDays > 0) for (let d = addDays(eventDate, -beforeDays); d < eventDate; d = addDays(d, 1)) free = Math.min(free, freeOnDay(quantity, usage, productId, d));
  // CR-2 (packagesOn, Off = not a package): a package is limited by its contents on every day it is out; its own
  // Catalog quantity caps it only when the Owner set it above 0
  const pkg = await (await import("@/lib/packages")).packageCheck(exec, productId, Math.max(free, 1), eventDate, lastHeldDay(eventDate, pickup), opts.block ? undefined : pickup);
  if (pkg) free = quantity > 0 ? Math.min(free, pkg.limit) : pkg.limit;
  // WF-16 (accessoryStockCheck, Off = no limit): no more units than its accessories allow on every day it is out
  if (opts.block) return free;
  const acc = await (await import("@/lib/accessory-stock")).accessoryCheck(exec, productId, free, eventDate, lastHeldDay(eventDate, pickup), pickup);
  return acc ? Math.min(free, acc.limit) : free;
}

/**
 * The use of one product from `fromISO` through `toISO` as its shared stock sees it: a laser item's pools (maze,
 * six-packs, four-packs), or the whole stock group's use added onto this item, day by day; just its own otherwise.
 */
export async function sharedUsage(productId: number, fromISO: string, toISO: string, exec: Executor = db): Promise<UsageMap> {
  // A laser item: what is left of its shared pools (maze, six-packs, four-packs) on every day it is out
  const laser = await laserPoolInfo(exec);
  if (laser.items.has(productId)) {
    const usage = await getUsage(fromISO, toISO, [...laser.items.keys()], exec);
    applyLaserPools(usage, laser);
    return usage;
  }
  const ids = await stockGroupIds(productId, exec);
  const usage = await getUsage(fromISO, toISO, ids, exec);
  if (ids.length > 1) {
    // Add the whole group's use onto this item, day by day
    const merged = new Map<string, Usage>();
    for (const id of ids)
      for (const [day, u] of usage.get(id) ?? []) {
        const m = merged.get(day) ?? { event: 0, pickup: 0, between: 0, held: 0 };
        merged.set(day, { event: m.event + u.event, pickup: m.pickup + u.pickup, between: (m.between ?? 0) + (u.between ?? 0), held: m.held + u.held, ...(m.pickupHeld || u.pickupHeld ? { pickupHeld: (m.pickupHeld ?? 0) + (u.pickupHeld ?? 0) } : {}) });
      }
    usage.set(productId, merged);
  }
  return usage;
}
