/**
 * Coverage items A191 (sub-categories) and A194 (collections), Complete Rental System Appendix A p30, built as switches
 * (Abraham, Dec 3, 2026, 2:52 PM). No database change: the Owner lists them in Admin by the names already in the
 * catalog. No new words: everything shown is the Owner's own category, collection and item names.
 *
 * A191 "siteSubCategoriesOn" (Off = every category stands alone, today), "siteSubCategories": one
 * "Parent category: Child, Child" per line. On (with category pages on): a parent's page links to its sub-categories,
 * and a sub-category's page links back to its parent.
 *
 * A194 "siteCollectionsOn" (Off = no collection pages, today), "siteCollections": one
 * "Collection name | address-word | item, item, item" per line, with an optional fourth part "| description" (the
 * page's description for Google, the Owner's own words; without it the page has none rather than the home page's). On: /collections/<address-word> lists those items.
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";
const key = (t: string) => t.trim().toLowerCase();
const splitList = (t: string) => t.split(",").map((x) => x.trim()).filter(Boolean);

export type SubCategories = Map<string, string[]>; // parent name (lower case) -> child names as typed

export function parseSubCategories(text: unknown): SubCategories {
  const out: SubCategories = new Map();
  const seenChild = new Set<string>();
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([^:]+?)\s*:\s*(.+)$/.exec(line);
    if (!m) continue;
    const kids = splitList(m[2]).filter((k) => key(k) !== key(m[1]) && !seenChild.has(key(k)));
    kids.forEach((k) => seenChild.add(key(k)));
    if (kids.length) out.set(key(m[1]), [...(out.get(key(m[1])) ?? []), ...kids]);
  }
  return out;
}

export function checkSubCategories(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const children = new Set<string>();
  const parents = new Set<string>();
  for (const line of lines) {
    const m = /^\s*([^:]+?)\s*:\s*(.+)$/.exec(line);
    if (!m || !splitList(m[2]).length) return "Write one line per parent as: Parent category: Sub-category, Sub-category.";
    if (/[<>|]/.test(line)) return "Use the category names only, with no < > or | signs.";
    parents.add(key(m[1]));
    for (const k of splitList(m[2])) {
      if (key(k) === key(m[1])) return `"${m[1]}" cannot be its own sub-category.`;
      if (children.has(key(k))) return `"${k}" is listed under two parents.`;
      children.add(key(k));
    }
  }
  for (const p of parents) if (children.has(p)) return "One level only: a sub-category cannot have sub-categories of its own.";
  return lines.length > 50 ? "Up to 50 parent categories." : null;
}

type Cat = { name: string; slug: string };
/** For one category page: its sub-categories (that have pages), and its parent (when it is a sub-category). */
export function categoryFamily(s: Record<string, unknown>, cat: Cat, all: readonly Cat[]): { children: Cat[]; parent: Cat | null } {
  if (!on(s.siteSubCategoriesOn)) return { children: [], parent: null };
  const map = parseSubCategories(s.siteSubCategories);
  const byName = new Map(all.map((c) => [key(c.name), c]));
  const children = (map.get(key(cat.name)) ?? []).map((n) => byName.get(key(n))).filter((c): c is Cat => Boolean(c) && c!.slug !== cat.slug);
  let parent: Cat | null = null;
  for (const [p, kids] of map) if (kids.some((k) => key(k) === key(cat.name))) parent = byName.get(p) ?? null;
  return { children, parent };
}

/** description = the Owner's optional fourth part, the page's description for Google (audit Dec 4). */
export type Collection = { name: string; slug: string; items: string[]; description: string };
export const COLLECTION_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseCollections(text: unknown): Collection[] {
  const out: Collection[] = [];
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const p = line.split("|").map((x) => x.trim());
    if ((p.length === 3 || p.length === 4) && p[0] && COLLECTION_SLUG.test(p[1]) && splitList(p[2]).length && !out.some((c) => c.slug === p[1])) out.push({ name: p[0], slug: p[1], items: splitList(p[2]), description: p[3] ?? "" });
  }
  return out;
}

export function checkCollections(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const slugs = new Set<string>();
  for (const line of lines) {
    const p = line.split("|").map((x) => x.trim());
    if ((p.length !== 3 && p.length !== 4) || !p[0] || !splitList(p[2] ?? "").length) return "Write one collection per line as: Collection name | address-word | item, item, item (and, if you like, | a short description for Google).";
    if (/[<>]/.test(line)) return "Plain words only: no < or > signs.";
    if (p[0].length > 80) return `"${p[0].slice(0, 20)}...": keep the name to 80 characters.`;
    if ((p[3] ?? "").length > 300) return `"${p[0]}": keep the description to 300 characters.`;
    if (!COLLECTION_SLUG.test(p[1]) || p[1].length > 60) return `"${p[0]}": the address-word uses small letters, digits and dashes only, like summer-favorites.`;
    if (slugs.has(p[1])) return `"${p[1]}" is used twice.`;
    slugs.add(p[1]);
  }
  return lines.length > 30 ? "Up to 30 collections." : null;
}

/** The collections that may show (Off = none). */
export function collectionsShown(s: Record<string, unknown>): Collection[] {
  return on(s.siteCollectionsOn) ? parseCollections(s.siteCollections) : [];
}

/** Audit Dec 3: only collections with at least one public item (an empty one has no page, so no sitemap or menu link). */
export function collectionsWithItems<T extends { name: string }>(s: Record<string, unknown>, items: readonly T[]): Collection[] {
  return collectionsShown(s).filter((c) => collectionItems(c, items).length > 0);
}

/** A collection's items, in the Owner's order, from the public catalog (unknown or hidden names are left out). */
export function collectionItems<T extends { name: string }>(c: Collection, items: readonly T[]): T[] {
  const byName = new Map(items.map((i) => [key(i.name), i]));
  return c.items.map((n) => byName.get(key(n))).filter((i): i is T => Boolean(i));
}
