/**
 * New plan, future phase built as switches (Abraham, Dec 3, 2026, 1:39 PM: "all new options possible in a switch to
 * change with click"): catalog search, sorting, list or grid view, badges and featured items on the category pages
 * (D1 #680-694, D1 p18 Phase 6). Admin "siteCatalogToolsOn", Off by default (today: the plain list).
 *
 * - Search: a box that keeps the items whose name or description has every typed word.
 * - Sort: the order set in Admin (today), name A to Z, or price low to high (only offered while prices are shown).
 * - View: grid (today's look) or list.
 * - Badges and featured: "siteItemBadges", one line per item, "Item name | badge words" (badge words optional), and
 *   "| featured" at the end puts the item first. The badge words are the Owner's own words.
 * - The box, sort and view words are new customer words: DRAFT until Abraham approves them, so on the live site the
 *   tools show only once "siteCatalogToolsWords" has his own words (as the FAQ and inquiry words).
 * Nothing about availability, stock or cost is used or shown.
 */
export type CatalogToolWords = { search: string; searchButton: string; sort: string; sortOrder: string; sortName: string; sortPrice: string; view: string; grid: string; list: string; none: string; featured: string };
export const DRAFT_CATALOG_TOOL_WORDS: CatalogToolWords = {
  search: "Search this category",
  searchButton: "Search",
  sort: "Sort by",
  sortOrder: "Our picks",
  sortName: "Name, A to Z",
  sortPrice: "Price, low to high",
  view: "View",
  grid: "Grid",
  list: "List",
  none: "No rental matches. Please call us and we will be happy to help.",
  featured: "Featured",
};
export const CATALOG_TOOL_WORD_NAMES = Object.keys(DRAFT_CATALOG_TOOL_WORDS) as (keyof CatalogToolWords)[];
export type CatalogSort = "order" | "name" | "price";
export type CatalogView = "grid" | "list";

const on = (v: unknown) => v === true || v === "true" || v === "on";
const MIDDLETOWN = /\bmiddletown\b/i;

export function parseToolWords(text: unknown): Partial<CatalogToolWords> {
  const out: Partial<CatalogToolWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (CATALOG_TOOL_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof CatalogToolWords] = m[2];
  }
  return out;
}
export function checkToolWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m || !(CATALOG_TOOL_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${CATALOG_TOOL_WORD_NAMES.join(", ")}.`;
    if (m[2].length > 80) return `"${m[1]}": keep it to 80 characters.`;
    if (/[<>]/.test(m[2])) return "Plain words only: no < or > signs.";
    if (MIDDLETOWN.test(m[2])) return "Middletown is served but never shown on the website: please leave it out.";
  }
  return null;
}

/** The tools' words while they may show: Off = null; on the live site only with the Owner's own words. */
export function catalogTools(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): CatalogToolWords | null {
  if (!on(s.siteCatalogToolsOn)) return null;
  const own = String(s.siteCatalogToolsWords ?? "").trim();
  if (!own && env.VERCEL_ENV === "production") return null;
  return { ...DRAFT_CATALOG_TOOL_WORDS, ...parseToolWords(own) };
}

export type ItemBadge = { badge: string; featured: boolean };
export function parseBadges(text: unknown): Map<string, ItemBadge> {
  const out = new Map<string, ItemBadge>();
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const parts = line.split("|").map((x) => x.trim());
    if (!parts[0]) continue;
    const featured = parts.slice(1).some((p) => p.toLowerCase() === "featured");
    const badge = parts.slice(1).find((p) => p && p.toLowerCase() !== "featured") ?? "";
    out.set(parts[0].toLowerCase(), { badge, featured });
  }
  return out;
}
export function checkBadges(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > 200) return "Up to 200 lines.";
  for (const l of lines) {
    const parts = l.split("|").map((x) => x.trim());
    if (!parts[0]) return `"${l}": start with the item's name, then | and the badge words.`;
    if (parts.length > 3) return `"${l}": write the item's name | badge words | featured (the last two are optional).`;
    if (parts.slice(1).some((p) => p.length > 30)) return `"${l}": keep badge words to 30 characters.`;
    if (/[<>]/.test(l)) return "Plain words only: no < or > signs.";
    if (MIDDLETOWN.test(l)) return "Middletown is served but never shown on the website: please leave it out.";
  }
  return null;
}

type Item = { id: number; name: string; description: string; priceCents: number };

export const parseSort = (v: unknown, pricesShown: boolean): CatalogSort => (v === "name" ? "name" : v === "price" && pricesShown ? "price" : "order");
export const parseView = (v: unknown): CatalogView => (v === "list" ? "list" : "grid");
export const cleanQuery = (v: unknown) => String(Array.isArray(v) ? v[0] : (v ?? "")).replace(/\s+/g, " ").trim().slice(0, 60);

/** The items to show: search (every word), then featured first, then the chosen order. The order set in Admin is kept for ties. */
export function applyCatalogTools<T extends Item>(items: T[], o: { q?: string; sort?: CatalogSort; badges?: Map<string, ItemBadge> }): T[] {
  const words = (o.q ?? "").toLowerCase().split(" ").filter(Boolean);
  const found = words.length ? items.filter((i) => words.every((w) => `${i.name} ${i.description}`.toLowerCase().includes(w))) : items;
  const place = new Map(items.map((i, n) => [i.id, n]));
  const feat = (i: T) => (o.badges?.get(i.name.toLowerCase())?.featured ? 0 : 1);
  return [...found].sort((a, b) => {
    const f = feat(a) - feat(b);
    if (f) return f;
    if (o.sort === "name") return a.name.localeCompare(b.name) || place.get(a.id)! - place.get(b.id)!;
    if (o.sort === "price") return (a.priceCents > 0 ? a.priceCents : Infinity) - (b.priceCents > 0 ? b.priceCents : Infinity) || place.get(a.id)! - place.get(b.id)!;
    return place.get(a.id)! - place.get(b.id)!;
  });
}
