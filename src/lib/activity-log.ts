import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { TZ, isValidISO } from "@/lib/dates";
import { likeContains } from "@/lib/filter-params";
import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";

/**
 * The Activity page's list (Owner), with its filters. Deep check A-32 (Abraham, Dec 2, 2026, 8:40 PM ET): besides
 * person, action and dates, an order number filter, a "Settings changes only" view, and an Excel or CSV download of
 * exactly what the filters show.
 */
export type ActivityFilters = { who?: string; what?: string; from?: string; to?: string; order?: string; settings?: string };
export type ActivityRow = { id: number; created_at: string; action: string; entity_type: string | null; entity_id: string | null; user_name: string | null; role: string | null; ip: string | null; before: unknown; after: unknown };

export async function activityRows(f: ActivityFilters, limit = 300): Promise<ActivityRow[]> {
  const conds = [sql`TRUE`];
  // Admin bug 1 (Dec 1, 2026): % and _ are searched as typed
  if (f.who) conds.push(sql`u.name ILIKE ${likeContains(f.who)}`);
  if (f.what) conds.push(sql`(a.action ILIKE ${likeContains(f.what)} OR a.entity_type ILIKE ${likeContains(f.what)})`);
  // Extra check N3: New York days (not UTC), and a date that isn't a real date is ignored instead of an error page
  if (f.from && isValidISO(f.from)) conds.push(sql`(a.created_at AT TIME ZONE ${TZ})::date >= ${f.from}::date`);
  if (f.to && isValidISO(f.to)) conds.push(sql`(a.created_at AT TIME ZONE ${TZ})::date <= ${f.to}::date`);
  // A-32: an order number (as staff see it, e.g. 11001) finds that order's rows (stored by its id)
  const n = String(f.order ?? "").replace(/\D/g, "");
  if (n && Number(n) > ORDER_NUMBER_OFFSET && Number(n) < 1e9) conds.push(sql`(a.entity_type = 'order' AND a.entity_id = ${String(Number(n) - ORDER_NUMBER_OFFSET)})`);
  if (f.settings === "1") conds.push(sql`(a.action LIKE 'settings.%' OR a.entity_type = 'settings' OR a.action LIKE 'config.%')`);
  return (
    await db.execute(sql`
      SELECT a.id, a.created_at::text, a.action, a.entity_type, a.entity_id, a.ip, a.before, a.after, u.name AS user_name, u.role
      FROM audit_log a LEFT JOIN admin_users u ON u.id = a.user_id
      WHERE ${sql.join(conds, sql` AND `)}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ${Math.max(1, Math.min(limit, 20000))}`)
  ).rows as ActivityRow[];
}

export const whoOf = (r: ActivityRow) => r.user_name ?? (r.action.startsWith("login") ? "Sign-in" : "System / Owner");
export const itemOf = (r: ActivityRow) => (r.entity_type ? `${r.entity_type.replace(/_/g, " ")}${r.entity_id ? ` ${r.entity_id}` : ""}` : "");

/** The download: one row per entry, Eastern time, the details as written in the log. */
export function activitySheet(rows: ActivityRow[]) {
  const when = (t: string) => new Date(t).toLocaleString("en-US", { timeZone: TZ, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const json = (v: unknown) => (v && !(typeof v === "object" && !Object.keys(v as object).length) ? JSON.stringify(v) : "");
  return { name: "Activity", header: ["When (Eastern)", "Who", "Role", "Action", "Item", "Before", "After"], rows: rows.map((r) => [when(r.created_at), whoOf(r), r.role ?? "", r.action.replace(/[._]/g, " "), itemOf(r), json(r.before), json(r.after)]) };
}
