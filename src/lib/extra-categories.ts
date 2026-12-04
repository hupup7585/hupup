import { sql } from "drizzle-orm";

/**
 * Main proof 3 (Dec 3, 2026; checklist A192, A193): an item shown in more than one category (a slide under Slides and
 * under Water Rides). Behind the Owner's switch extraCategoriesOn (Off by default = today: each item is in its one
 * Catalog category). The extra categories are the setting extraCategories, one item a line:
 *   Castle Bounce House: Water Rides, Party Packages
 *   #12: Water Rides
 * Kept in the setting (no migration); the item's own category and stock are unchanged (one item, one stock). With the
 * switch on, the website's category pages also list the item under each extra category, and a rate rule written for a
 * category ("category Water Rides: fixed = $250", rateRulesOn) prices the item there too (A193: a price for a category).
 */
export const extraCategoriesOn = (s: Record<string, unknown> | null | undefined) => s?.extraCategoriesOn === true || s?.extraCategoriesOn === "true";

/** item name (lower case) or "#id" -> extra category names (lower case). */
export function parseExtraCategories(raw: unknown): { map: Map<string, string[]>; problem: string | null } {
  const map = new Map<string, string[]>();
  const ls = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of ls.entries()) {
    const m = /^(.+?):\s*(.+)$/.exec(l);
    if (!m || /[<>]/.test(l)) return { map, problem: `Line ${i + 1}: write the item, a colon and its other categories, for example Castle Bounce House: Water Rides.` };
    const cats = m[2].split(",").map((c) => c.replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean);
    map.set(m[1].trim().toLowerCase(), [...(map.get(m[1].trim().toLowerCase()) ?? []), ...cats]);
  }
  return { map, problem: null };
}
export const checkExtraCategories = (v: string): string | null => parseExtraCategories(v).problem;

/** One item's extra categories (switch Off = none). */
export function extraCategoriesOf(s: Record<string, unknown>, item: { id: number; name: string }): string[] {
  if (!extraCategoriesOn(s)) return [];
  const { map } = parseExtraCategories(s.extraCategories);
  return [...(map.get(item.name.trim().toLowerCase()) ?? []), ...(map.get(`#${item.id}`) ?? [])];
}

/** Is this item listed under the category (by its extra categories)? */
export const listedUnder = (s: Record<string, unknown>, item: { id: number; name: string }, categoryName: string) => extraCategoriesOf(s, item).includes(categoryName.trim().toLowerCase());

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** For the price step: the settings read through the caller's connection. */
export async function extraCategorySettings(exec: Exec): Promise<Record<string, unknown>> {
  const rows = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('extraCategoriesOn', 'extraCategories')`)).rows as { key: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
