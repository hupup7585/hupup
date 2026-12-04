import { sql } from "drizzle-orm";
import { ACTIVE_ORDER_SQL, sharedUsage, freeOnDay, lastCountedDay, pickupDayCounted, type Usage, type UsageMap } from "@/lib/availability";
import { addDays } from "@/lib/dates";
import { accessoryNeedsInEffect, shortDay } from "@/lib/accessory-stock";
import type { AccessoryNeeds } from "@/lib/accessory-needs";
import { parseNestedPackageContents, parsePackageContents, type PackageContents } from "@/lib/package-contents";

export { parsePackageContents, packageContentsRule, type PackageContents } from "@/lib/package-contents";

/*
 * New plan Main, CR-2 (Complete Rental p5 §4, p8 §5.4; checklist 240-249; plan item 9): packages. A package is an
 * ordinary Catalog item with its own price (e.g. "Party Pack" = 1 maze + 2 bounce houses) whose availability comes from
 * its contents. Owner switch packagesOn (Off to start = nothing changes anywhere) and the setting packageContents:
 * {"<package id>": {"<item id>": units per package}}. Built the same way as the accessory stock (WF-16): no new table,
 * a package "needs" its contents, but with its own switch and its own setting, so turning one on never turns on the other.
 *
 * With the switch On:
 *  - getUsage counts, for each item in a package, (units x qty) of every booking of that package, on the days that
 *    booking holds its unit (delivery day and days in between; the pickup day frees it, as for any item). So every
 *    check that reads getUsage (stock groups, laser pools, the calendar, the locked booking step) sees the maze taken.
 *  - checkBookable limits a package to what its contents allow on every day it is out.
 *  - lockStock locks the contents with the package (one id-ordered statement), and the locked booking step
 *    (reserveInTx) refuses the booking with the reason, so two packages that share the only maze, or a package and a
 *    direct maze booking, can never both take it.
 *  - Price: the package line is charged at the package's own price; its contents are not order lines, so they are
 *    never charged separately.
 *  - The package's own Catalog quantity: 0 = no limit of its own (only its contents count); any other number also caps
 *    how many packages go out on one day, like any item.
 *  - One level only: a package never contains another package.
 *
 * Together with the accessory stock (both switches On), nothing is counted twice. For each item X a package takes
 * D(X) = the larger of (X listed in the package) and (the accessories its contents need of X), per package. The
 * accessory step already counts the package's own accessory needs A(X) (when the Owner listed the package itself in
 * Accessories Each Item Needs), so this step adds only what is beyond them: max(0, D(X) - A(X)). Each package therefore
 * takes the larger of the two ways of saying it needs X, never their sum. Cleaning days after pickup (CR-7) follow an
 * item's own bookings only, not the items inside a package.
 */

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

const isOn = (v: unknown) => v === true || v === "true";

/** The two contents settings as one object (the nested list wins for a package listed in both). */
function mergeContents(a: unknown, b: unknown): Record<string, unknown> {
  const obj = (x: unknown) => {
    try {
      const o = typeof x === "string" ? (x.trim() ? JSON.parse(x) : {}) : x;
      return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  return { ...obj(a), ...obj(b) };
}

/** The packages in effect, read through the caller's connection: null while packagesOn is Off or none is set. */
export async function packagesInEffect(exec: Exec): Promise<PackageContents | null> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('packagesOn', 'packageContents', 'nestedPackagesOn', 'nestedPackageContents')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  if (!isOn(v.get("packagesOn"))) return null;
  // Main proof 3 (nestedPackagesOn, Off = one level, as today): the packages listed in nestedPackageContents may contain
  // other packages; each counts by the contents of the packages inside it (packageContents keeps its one-level check)
  const p = isOn(v.get("nestedPackagesOn")) ? parseNestedPackageContents(mergeContents(v.get("packageContents"), v.get("nestedPackageContents"))) : parsePackageContents(v.get("packageContents"));
  return p.size ? p : null;
}

/**
 * What one unit of this package takes of each item: its contents, and (only while the accessory stock is in effect)
 * the accessories its contents need; for an item named both ways, the larger of the two, never the sum.
 */
export function packageDemand(packageId: number, contents: PackageContents, needs: AccessoryNeeds | null): Map<number, number> {
  const own = contents.get(packageId);
  const d = new Map<number, number>(own ?? []);
  if (own && needs) {
    const via = new Map<number, number>();
    for (const [c, n] of own) for (const need of needs.get(c) ?? []) via.set(need.accessoryProductId, (via.get(need.accessoryProductId) ?? 0) + n * need.qtyPerUnit);
    for (const [x, n] of via) if (x !== packageId) d.set(x, Math.max(d.get(x) ?? 0, n));
  }
  return d;
}

/** The part of the demand the accessory step does not count already (the package's own accessory needs). */
function extraDemand(packageId: number, contents: PackageContents, needs: AccessoryNeeds | null): Map<number, number> {
  const out = new Map<number, number>();
  const counted = new Map((needs?.get(packageId) ?? []).map((n) => [n.accessoryProductId, n.qtyPerUnit]));
  for (const [x, n] of packageDemand(packageId, contents, needs)) {
    const more = n - (counted.get(x) ?? 0);
    if (more > 0) out.set(x, more);
  }
  return out;
}

/** The items these packages take (to lock them with the packages). Empty while the switch is Off. */
export async function packageItemIdsFor(exec: Exec, productIds: number[]): Promise<number[]> {
  const contents = await packagesInEffect(exec);
  if (!contents) return [];
  const needs = await accessoryNeedsInEffect(exec);
  return [...new Set(productIds.flatMap((id) => [...packageDemand(id, contents, needs).keys()]))];
}

/**
 * getUsage step: add onto each item the units that bookings of packages containing it take, day by day, with the same
 * kinds (delivery day, in between, pickup day shown but not counted) as the booking itself. Only for items asked for
 * (`productIds`, or all). Nothing at all while the switch is Off.
 */
export async function addPackageUse(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const contents = await packagesInEffect(exec);
  if (!contents) return;
  const needs = await accessoryNeedsInEffect(exec);
  const wanted = (id: number) => !productIds || !productIds.length || productIds.includes(id);
  const extra = new Map([...contents.keys()].map((p) => [p, [...extraDemand(p, contents, needs)].filter(([x]) => wanted(x))] as const).filter(([, l]) => l.length));
  if (!extra.size) return;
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
      AND oi.product_id IN (${sql.join([...extra.keys()].map((id) => sql`${id}`), sql`, `)})
    GROUP BY 1, 2, 3`);
  // WF-19 (blockPickupDay On, marked on the map by getUsage): the pickup day holds the package's items too
  const pickupCounts = pickupDayCounted(map);
  for (const r of res.rows as { product_id: number; day: string; kind: string; qty: number; held: number }[]) {
    for (const [x, per] of extra.get(Number(r.product_id)) ?? []) {
      const q = Number(r.qty) * per;
      const byDay = map.get(x) ?? new Map<string, Usage>();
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
        u.held += Number(r.held) * per;
        u.package = (u.package ?? 0) + q;
      }
      byDay.set(r.day, u);
      map.set(x, byDay);
    }
  }
}

/**
 * How many units of this package its contents allow from `eventDate` through `lastDay` (the days the booking holds
 * its unit), and, when fewer than `qty`, the reason ("No maze free on Dec 11"). null when it is not a package or the
 * switch is Off.
 */
export async function packageCheck(exec: Exec, productId: number, qty: number, eventDate: string, lastDay: string, pickupDate?: string): Promise<{ limit: number; message: string | null } | null> {
  const contents = await packagesInEffect(exec);
  if (!contents?.has(productId)) return null;
  const demand = packageDemand(productId, contents, await accessoryNeedsInEffect(exec));
  let limit = Infinity;
  let message: string | null = null;
  for (const [x, per] of demand) {
    const p = (await exec.execute(sql`SELECT name, quantity FROM products WHERE id = ${x}`)).rows[0] as { name: string; quantity: number } | undefined;
    const quantity = Number(p?.quantity ?? 0);
    // WF-19: given the booking's pickup day, it is checked too while blockPickupDay is On (read from the usage itself)
    const usage = await sharedUsage(x, eventDate, pickupDate && pickupDate > lastDay ? pickupDate : lastDay, exec as never);
    const counted = pickupDate ? lastCountedDay(usage, eventDate, pickupDate) : lastDay;
    const through = counted > lastDay ? counted : lastDay;
    for (let d = eventDate; d <= through; d = addDays(d, 1)) {
      const free = freeOnDay(quantity, usage, x, d);
      const allows = Math.floor(free / per);
      if (allows < qty && !message) {
        const name = (p?.name ?? "item").trim().toLowerCase();
        message = free <= 0 ? `No ${name} free on ${shortDay(d)}` : `Not enough ${name} free on ${shortDay(d)} (${free} free, ${qty * per} needed)`;
      }
      limit = Math.min(limit, allows);
    }
  }
  return { limit: Number.isFinite(limit) ? Math.max(0, limit) : 0, message };
}
