import { sql } from "drizzle-orm";
import { ACTIVE_ORDER_SQL, type Usage, type UsageMap } from "@/lib/services/availability";
import { addDays } from "@/lib/dates";

/*
 * Admin idea #10 (Abraham, Dec 4, 2026): season rules. Close items for the winter and open them in the spring.
 * Owner switch seasonRulesOn (Off to start = nothing changes anywhere) and the setting seasonRules, one rule per line:
 *
 *   12        : 11-15 to 04-01      item 12 closed every year from November 15 through April 1
 *   c:3       : 11-15 to 04-01      every item in category 3
 *   12        : 2027-01-04 to 2027-02-28   one time only
 *
 * A closed day counts every unit of the item as out (like a stock block for all units), so the website, the phone and
 * Admin all see it as not available, through getUsage. Bookings already made are not changed or cancelled: the
 * Owner sees them in the list of bookings on closed days (seasonConflicts) and decides.
 */
export { SEASON_CLOSED, parseSeasonRules, seasonRulesRule, closedOn, ruleCovers, type SeasonRule } from "@/lib/season-rules-parse";
import { closedOn, parseSeasonRules, ruleCovers, SEASON_CLOSED, type SeasonRule } from "@/lib/season-rules-parse";

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };
const isOn = (v: unknown) => v === true || v === "true";

/** The rules in effect, read through the caller's connection: [] while seasonRulesOn is Off. */
export async function seasonRulesInEffect(exec: Exec): Promise<SeasonRule[]> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('seasonRulesOn', 'seasonRules')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  return isOn(v.get("seasonRulesOn")) ? parseSeasonRules(v.get("seasonRules")) : [];
}

/** getUsage step: on each closed day, every unit of the item counts as out. Nothing at all while the switch is Off. */
export async function addSeasonClosures(map: UsageMap, fromISO: string, toISO: string, productIds: number[] | undefined, exec: Exec): Promise<void> {
  const rules = await seasonRulesInEffect(exec);
  if (!rules.length) return;
  const filter = productIds && productIds.length ? sql`WHERE id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const products = (await exec.execute(sql`SELECT id, category_id FROM products ${filter}`)).rows as { id: number; category_id: number | null }[];
  for (const p of products) {
    const mine = rules.filter((r) => ruleCovers(r, Number(p.id), p.category_id == null ? null : Number(p.category_id)));
    if (!mine.length) continue;
    const byDay = map.get(Number(p.id)) ?? new Map<string, Usage>();
    for (let d = fromISO; d <= toISO; d = addDays(d, 1)) {
      if (!mine.some((r) => closedOn(r, d))) continue;
      const u = byDay.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
      if (!u.season) u.between = (u.between ?? 0) + SEASON_CLOSED;
      u.season = true;
      byDay.set(d, u);
    }
    map.set(Number(p.id), byDay);
  }
}

/** Bookings already made on closed days (for the Owner to decide; nothing is changed or cancelled). */
export async function seasonConflicts(exec: Exec, fromISO: string, toISO: string): Promise<{ orderId: number; productId: number; day: string }[]> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key = 'seasonRules'`);
  const rules = parseSeasonRules((r.rows[0] as { value?: unknown } | undefined)?.value);
  if (!rules.length) return [];
  const rows = (await exec.execute(sql`
    SELECT o.id AS order_id, oi.product_id AS product_id, p.category_id AS category_id, o.event_date::text AS day
    FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
    WHERE ${ACTIVE_ORDER_SQL} AND o.event_date BETWEEN ${fromISO}::date AND ${toISO}::date
  `)).rows as { order_id: number; product_id: number; category_id: number | null; day: string }[];
  return rows
    .filter((x) => rules.some((r) => ruleCovers(r, Number(x.product_id), x.category_id == null ? null : Number(x.category_id)) && closedOn(r, x.day)))
    .map((x) => ({ orderId: Number(x.order_id), productId: Number(x.product_id), day: x.day }));
}
