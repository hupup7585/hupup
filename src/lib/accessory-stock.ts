import { sql } from "drizzle-orm";
import { ACTIVE_ORDER_SQL, sharedUsage, freeOnDay, lastCountedDay, pickupDayCounted, type Usage, type UsageMap } from "@/lib/availability";
import { addDays } from "@/lib/dates";
import { parseAccessoryNeeds, type AccessoryNeeds } from "@/lib/accessory-needs";

export { parseAccessoryNeeds, accessoryNeedsRule, type AccessoryNeed, type AccessoryNeeds } from "@/lib/accessory-needs";

/*
 * New plan Main, WF-16 (Website-First p6 §5; plan item 8): accessories that are limited stock themselves. Example: every
 * bounce house needs 1 blower and there are 2 blowers, so a third bounce house on the same day is refused ("No blower
 * free on Dec 11"). Owner switch accessoryStockCheck (Off to start = nothing changes anywhere).
 *
 * The needs are the setting accessoryNeeds: a JSON object from an item's product id to the accessories each unit of it
 * needs, e.g. {"12": [{"accessoryProductId": 30, "qtyPerUnit": 1}]}. Empty (the starting value) = no needs. An
 * accessory is an ordinary Catalog item with its own quantity; it can also be booked on its own.
 *
 * With the switch On:
 *  - getUsage counts, for each accessory, its own bookings plus (needs x qty) of every booking of an item that needs it,
 *    on the same days that booking holds its unit (delivery day and days in between; the pickup day frees it, as for
 *    any item). So every check that reads getUsage sees the accessory's real use.
 *  - checkBookable limits an item to what its accessories allow on every day it is out.
 *  - lockStock locks the accessories with the items (one id-ordered statement), and the locked booking step
 *    (reserveInTx) refuses the booking with the reason, so two bookings can never both take the last blower.
 * One level only: an accessory's own needs are not followed further.
 */

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

const isOn = (v: unknown) => v === true || v === "true";

/**
 * The needs in effect, read through the caller's connection (a locked booking step sees the same values): null while
 * accessoryStockCheck is Off or no needs are set.
 */
export async function accessoryNeedsInEffect(exec: Exec): Promise<AccessoryNeeds | null> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('accessoryStockCheck', 'accessoryNeeds')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  if (!isOn(v.get("accessoryStockCheck"))) return null;
  const needs = parseAccessoryNeeds(v.get("accessoryNeeds"));
  return needs.size ? needs : null;
}

/** The accessories these items need (to lock them with the items). Empty while the switch is Off. */
export async function accessoryIdsFor(exec: Exec, productIds: number[]): Promise<number[]> {
  const needs = await accessoryNeedsInEffect(exec);
  if (!needs) return [];
  return [...new Set(productIds.flatMap((id) => (needs.get(id) ?? []).map((n) => n.accessoryProductId)))];
}

/**
 * getUsage step: add onto each accessory the units that bookings of the items needing it take, day by day, with the
 * same kinds (delivery day, in between, pickup day shown but not counted) as the booking itself. Only for accessories
 * asked for (`productIds`, or all). Nothing at all while the switch is Off.
 */
export async function addAccessoryUse(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const needs = await accessoryNeedsInEffect(exec);
  if (!needs) return;
  const wanted = (acc: number) => !productIds || !productIds.length || productIds.includes(acc);
  const items = [...needs].filter(([, list]) => list.some((n) => wanted(n.accessoryProductId))).map(([id]) => id);
  if (!items.length) return;
  const res = await exec.execute(sql`
    SELECT oi.product_id AS product_id,
           d.day::text AS day,
           d.kind AS kind,
           SUM(oi.qty)::int AS qty,
           SUM(CASE WHEN o.status = 'HOLD' THEN oi.qty ELSE 0 END)::int AS held
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    CROSS JOIN LATERAL (
      SELECT g::date AS day,
             CASE WHEN g::date = o.event_date THEN 'event' WHEN g::date = o.pickup_date THEN 'pickup' ELSE 'between' END AS kind
      FROM generate_series(o.event_date::timestamp, greatest(o.pickup_date, o.event_date)::timestamp, interval '1 day') AS g
    ) AS d
    WHERE ${ACTIVE_ORDER_SQL}
      AND d.day BETWEEN ${fromISO}::date AND ${toISO}::date
      AND oi.product_id IN (${sql.join(items.map((id) => sql`${id}`), sql`, `)})
    GROUP BY 1, 2, 3`);
  // WF-19 (blockPickupDay On, marked on the map by getUsage): the pickup day holds the accessory too
  const pickupCounts = pickupDayCounted(map);
  for (const r of res.rows as { product_id: number; day: string; kind: string; qty: number; held: number }[]) {
    for (const n of needs.get(Number(r.product_id)) ?? []) {
      if (!wanted(n.accessoryProductId)) continue;
      const q = Number(r.qty) * n.qtyPerUnit;
      const byDay = map.get(n.accessoryProductId) ?? new Map<string, Usage>();
      const u = byDay.get(r.day) ?? { event: 0, pickup: 0, between: 0, held: 0 };
      if (r.kind === "event") u.event += q;
      else if (r.kind === "pickup") {
        u.pickup += q;
        if (pickupCounts) {
          u.between = (u.between ?? 0) + q;
          u.pickupHeld = (u.pickupHeld ?? 0) + q;
        }
      } else u.between = (u.between ?? 0) + q;
      if (r.kind !== "pickup" || pickupCounts) {
        u.held += Number(r.held) * n.qtyPerUnit;
        u.accessory = (u.accessory ?? 0) + q;
      }
      byDay.set(r.day, u);
      map.set(n.accessoryProductId, byDay);
    }
  }
}

const maxDay = (a: string, b: string) => (a > b ? a : b);

/** "Dec 11" */
export function shortDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * How many units of this item its accessories allow from `eventDate` through `lastDay` (the days the booking holds
 * its unit), and, when fewer than `qty`, the reason ("No blower free on Dec 11"). null when the item needs nothing or
 * the switch is Off. WF-19: given the booking's `pickupDate`, its pickup day is checked too while blockPickupDay is On
 * (read from the usage itself, nothing extra).
 */
export async function accessoryCheck(exec: Exec, productId: number, qty: number, eventDate: string, lastDay: string, pickupDate?: string): Promise<{ limit: number; message: string | null } | null> {
  const needs = (await accessoryNeedsInEffect(exec))?.get(productId);
  if (!needs?.length) return null;
  let limit = Infinity;
  let message: string | null = null;
  for (const n of needs) {
    const p = (await exec.execute(sql`SELECT name, quantity FROM products WHERE id = ${n.accessoryProductId}`)).rows[0] as { name: string; quantity: number } | undefined;
    const quantity = Number(p?.quantity ?? 0);
    const usage = await sharedUsage(n.accessoryProductId, eventDate, pickupDate && pickupDate > lastDay ? pickupDate : lastDay, exec as never);
    const through = pickupDate ? maxDay(lastDay, lastCountedDay(usage, eventDate, pickupDate)) : lastDay;
    for (let d = eventDate; d <= through; d = addDays(d, 1)) {
      const free = freeOnDay(quantity, usage, n.accessoryProductId, d);
      const allows = Math.floor(free / n.qtyPerUnit);
      if (allows < qty && !message) {
        const name = (p?.name ?? "accessory").trim();
        message = free <= 0 ? `No ${name.toLowerCase()} free on ${shortDay(d)}` : `Not enough ${name.toLowerCase()} free on ${shortDay(d)} (${free} free, ${qty * n.qtyPerUnit} needed)`;
      }
      limit = Math.min(limit, allows);
    }
  }
  return { limit: Number.isFinite(limit) ? Math.max(0, limit) : 0, message };
}
