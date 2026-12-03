/**
 * Decided item A12 (Abraham, Nov 8-9, 2026): the side menu's groups and items stay in the decided order (the default).
 * The listed alternative: the Owner reorders groups and items (menuOrder) and hides entries per role (menuHideSecretary,
 * menuHideDelivery), all in All Settings, System; empty = the decided menu. Hiding a link only tidies the menu: what
 * each person may open is still set by their ticks, and the server checks it.
 *
 * menuOrder, one line per group, in the wanted order: "Staff" or "Orders & bookings: Calendar, Orders" (those items
 * first, in that order; the rest follow as today). Unlisted groups follow in today's order. Names match without
 * capitals mattering; a name that matches nothing is ignored.
 */
type G<I> = { title: string | null; items: I[] };
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function parseMenuOrder(raw: string): { group: string; items: string[] }[] {
  return String(raw ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(":");
      return i < 0 ? { group: norm(l), items: [] } : { group: norm(l.slice(0, i)), items: l.slice(i + 1).split(",").map(norm).filter(Boolean) };
    });
}
export const parseHidden = (raw: string) => String(raw ?? "").split(/[\n,]/).map(norm).filter(Boolean);

/** The menu in the Owner's order, without the entries hidden for this role. `label` reads an item's name. */
export function arrangeNav<I>(groups: G<I>[], label: (i: I) => string, order: string, hidden: string[] = []): G<I>[] {
  const want = parseMenuOrder(order);
  const hide = new Set(hidden);
  const rank = (title: string | null) => (title === null ? -1 : (() => { const i = want.findIndex((w) => w.group === norm(title)); return i < 0 ? want.length : i; })());
  return groups
    .map((g, at) => ({ g, at }))
    .sort((a, b) => rank(a.g.title) - rank(b.g.title) || a.at - b.at)
    .map(({ g }) => {
      const items = g.items.filter((i) => !hide.has(norm(label(i))));
      const first = want.find((w) => g.title !== null && w.group === norm(g.title))?.items ?? [];
      const r = (i: I) => { const k = first.indexOf(norm(label(i))); return k < 0 ? first.length : k; };
      return { ...g, items: items.map((i, at) => ({ i, at })).sort((a, b) => r(a.i) - r(b.i) || a.at - b.at).map(({ i }) => i) };
    })
    .filter((g) => g.items.length > 0);
}

export const checkMenuText = (v: string) => (v.length <= 2000 && !/[<>]/.test(v) ? null : "Up to 2000 characters, without < or >.");
