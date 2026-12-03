import { sql, type SQL } from "drizzle-orm";
import { CHANNELS, type Channel } from "@/lib/db/schema";

/**
 * New plan WF-4.1-7 (Dec 3, 2026): Dashboard filters beside the week, month and year chips: item category, who placed the
 * booking, how it came in, its status and its delivery area. Behind the Owner's switch dashboardFiltersOn (default Off =
 * no filters, as today). They narrow the sales numbers, the item leaderboard and the phone and in-person split; the
 * other cards stay as they are. Read from the page address, checked here; anything else is ignored.
 */
export type DashFilter = { category?: number; staff?: number; channel?: Channel; status?: "CONFIRMED" | "DELIVERED" | "PICKED_UP"; /** the delivery area as saved on the order (its name on the delivery map, or kj / area on older orders) */ zone?: string };

export const FILTER_STATUSES = ["CONFIRMED", "DELIVERED", "PICKED_UP"] as const;
/** Audit (Dec 3, 2026): orders save the delivery area's name (from the map), so the filter lists the names on orders;
 * older orders saved kj or area, shown with these names. */
export const ZONE_LABEL: Record<string, string> = { kj: "Kiryas Joel", area: "Nearby Towns", outside: "Farther Out" };
export const zoneLabel = (z: string) => ZONE_LABEL[z] ?? z;
export const CHANNEL_LABEL: Record<Channel, string> = { PHONE: "Phone", POS: "In Person (New Booking)", WEB: "Website" };

export const dashboardFiltersOn = (s: Record<string, unknown>) => s.dashboardFiltersOn === true;

const id = (v: unknown) => (typeof v === "string" && /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : undefined);

export function parseDashFilter(sp: Record<string, string | undefined>): DashFilter {
  const f: DashFilter = {};
  if (id(sp.category)) f.category = id(sp.category);
  if (id(sp.staff)) f.staff = id(sp.staff);
  if ((CHANNELS as readonly string[]).includes(sp.channel ?? "")) f.channel = sp.channel as Channel;
  if ((FILTER_STATUSES as readonly string[]).includes(sp.status ?? "")) f.status = sp.status as DashFilter["status"];
  const z = (sp.zone ?? "").trim();
  if (z && z.length <= 80 && !/[\u0000-\u001f<>]/.test(z)) f.zone = z;
  return f;
}

export const isFiltered = (f: DashFilter) => Object.keys(f).length > 0;

/** The filter as extra SQL on orders "o" (empty filter = TRUE). itemCategory: the line's own category (leaderboard). */
export function filterSql(f: DashFilter = {}, itemCategory?: SQL): SQL {
  const parts: SQL[] = [];
  if (f.category) parts.push(itemCategory ? sql`${itemCategory} = ${f.category}` : sql`EXISTS (SELECT 1 FROM order_items fi JOIN products fp ON fp.id = fi.product_id WHERE fi.order_id = o.id AND fp.category_id = ${f.category})`);
  if (f.staff) parts.push(sql`o.created_by_staff_id = ${f.staff}`);
  if (f.channel) parts.push(sql`o.channel = ${f.channel}`);
  if (f.status) parts.push(sql`o.status = ${f.status}`);
  if (f.zone) parts.push(sql`o.delivery_zone = ${f.zone}`);
  return parts.length ? sql.join(parts, sql` AND `) : sql`TRUE`;
}

/** Audit (Dec 3, 2026): with an item category chosen, the sales are that category's lines only (not the whole order). */
export function revenueSql(f: DashFilter = {}): SQL {
  return f.category
    ? sql`(SELECT COALESCE(SUM(ri.qty * ri.unit_price_cents), 0) FROM order_items ri JOIN products rp ON rp.id = ri.product_id WHERE ri.order_id = o.id AND rp.category_id = ${f.category})`
    : sql`o.subtotal_cents`;
}

/** The page address part for the filter (kept when the range chip changes). */
export function filterQuery(f: DashFilter): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return s ? `&${s}` : "";
}
