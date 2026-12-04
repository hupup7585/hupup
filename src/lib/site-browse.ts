/**
 * Coverage A690 (filters), A683 (sold-out overlay) and A691 (mega menu): Complete Rental System, Appendix A p46.
 * Built behind switches by Abraham's rule (Dec 3, 2026, 1:39 PM); all Off = today's category pages and menu.
 * - Filters ("siteItemFiltersOn"): the Owner tags items in Admin ("Item name | Tag, Tag"); a category page shows one
 *   pill per tag and the "All" pill. The tags are the Owner's words; the "All" pill's label is new customer words:
 *   DRAFT until he types his own ("siteItemFilterAllLabel"), so on the live site the pills wait for it.
 * - Booked up ("siteSoldOutOn"): the Owner lists items that are booked up (one per line); their cards show a badge.
 *   A manual list only: it never reads bookings, so it never shows availability (WF p4). The badge's words are
 *   DRAFT until he types his own ("siteSoldOutLabel").
 * - Categories menu ("siteMegaMenuOn"): the header's menu gets one more entry that opens a list of the category pages
 *   (only while category pages are on). Its label is DRAFT until he types his own ("siteMegaMenuLabel").
 * Client-safe: no server imports.
 */
export const DRAFT_FILTER_ALL = "All";
export const DRAFT_SOLD_OUT = "Booked Up";
export const DRAFT_MEGA_MENU = "Rentals";

type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true" || v === "on";
const key = (n: string) => n.trim().toLowerCase();
const lines = (t: unknown) => String(t ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);

/** Words that need the Owner's version on the live site: null = may not show there yet. */
function words(own: unknown, draft: string, env: Env): string | null {
  const t = String(own ?? "").trim();
  if (env.VERCEL_ENV === "production" && !t) return null;
  return t || draft;
}
export function checkShortLabel(v: string): string | null {
  const t = String(v ?? "").trim();
  return !t || (t.length <= 40 && !/[<>]/.test(t)) ? null : "Plain words, up to 40 characters.";
}

/* ---------- A690 filters ---------- */
export function parseItemFilters(text: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of lines(text)) {
    const [name, tags] = l.split("|");
    const list = [...new Set(String(tags ?? "").split(",").map((t) => t.trim()).filter(Boolean))];
    if (name?.trim() && list.length) out.set(key(name), list);
  }
  return out;
}
export function checkItemFilters(text: string): string | null {
  for (const l of lines(text)) {
    const [name, tags, more] = l.split("|");
    if (more !== undefined || !name?.trim() || !String(tags ?? "").trim()) return 'Write one "Item name | Tag, Tag" per line.';
    if (/[<>]/.test(l)) return "Plain words only: no < or > signs.";
    if (String(tags).split(",").some((t) => t.trim().length > 30)) return "Keep each tag to 30 characters.";
  }
  return null;
}
export type Filters = { all: string; tags: Map<string, string[]> };
export function itemFilters(s: Record<string, unknown>, env: Env = process.env): Filters | null {
  if (!on(s.siteItemFiltersOn)) return null;
  const all = words(s.siteItemFilterAllLabel, DRAFT_FILTER_ALL, env);
  const tags = parseItemFilters(s.siteItemFilters);
  return all && tags.size ? { all, tags } : null;
}
/** The tags used by these items, in first-seen order (case kept from the first use). */
export function tagsFor(items: { name: string }[], f: Filters): string[] {
  const seen = new Map<string, string>();
  for (const i of items) for (const t of f.tags.get(key(i.name)) ?? []) if (!seen.has(key(t))) seen.set(key(t), t);
  return [...seen.values()];
}
export function applyFilter<T extends { name: string }>(items: T[], f: Filters | null, tag: unknown): { items: T[]; tag: string | null } {
  const want = key(String(Array.isArray(tag) ? tag[0] : (tag ?? "")).slice(0, 30));
  if (!f || !want) return { items, tag: null };
  const hit = tagsFor(items, f).find((t) => key(t) === want);
  if (!hit) return { items, tag: null };
  return { items: items.filter((i) => (f.tags.get(key(i.name)) ?? []).some((t) => key(t) === want)), tag: hit };
}

/** A filter pill's link: the tag, keeping the visitor's search, sort and view (defaults left out); "?" = all. */
export function filterHref(tag: string, keep: { q?: string; sort?: string; view?: string } = {}): string {
  const p = new URLSearchParams();
  if (tag) p.set("f", tag);
  if (keep.q) p.set("q", keep.q);
  if (keep.sort && keep.sort !== "order") p.set("sort", keep.sort);
  if (keep.view && keep.view !== "grid") p.set("view", keep.view);
  const s = p.toString();
  return s ? `?${s}` : "?";
}

/* ---------- A683 booked up ---------- */
export function soldOut(s: Record<string, unknown>, env: Env = process.env): { label: string; names: Set<string> } | null {
  if (!on(s.siteSoldOutOn)) return null;
  const label = words(s.siteSoldOutLabel, DRAFT_SOLD_OUT, env);
  const names = new Set(lines(s.siteSoldOutItems).map(key));
  return label && names.size ? { label, names } : null;
}
export const isSoldOut = (so: ReturnType<typeof soldOut>, name: string) => Boolean(so?.names.has(key(name)));
export function checkSoldOutItems(text: string): string | null {
  return lines(text).some((l) => l.length > 120 || /[<>|]/.test(l)) ? "One item name per line, up to 120 characters." : null;
}

/* ---------- A691 categories menu ---------- */
export type MegaMenu = { label: string; links: [string, string][] };
export function megaMenu(s: Record<string, unknown>, cats: { name: string; slug: string }[], env: Env = process.env): MegaMenu | null {
  if (!on(s.siteMegaMenuOn) || !on(s.siteCategoryPagesOn) || !cats.length) return null;
  const label = words(s.siteMegaMenuLabel, DRAFT_MEGA_MENU, env);
  return label ? { label, links: cats.map((c) => [c.name, `/categories/${c.slug}`]) } : null;
}
