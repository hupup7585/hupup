/**
 * Main proof 3 (Dec 3, 2026; checklist A199): one product with versions to pick from (a size or a model). Behind the
 * Owner's switch variationsOn (Off by default = today: each version is its own Catalog item, shown on its own). Each
 * version stays its own Catalog item with its own price and stock; the setting itemVariations groups them, one product
 * a line, each version as its name and its Catalog item number:
 *   Castle Bounce House: Small = #12, Large = #13
 * With the switch on, New Booking's "nearest options" for an item with none free also lists the other versions of it
 * that are free that day (staff only; posAlternativesOn shows that box).
 */
export type Variation = { label: string; productId: number };
export type VariationGroup = { product: string; versions: Variation[] };

export const variationsOn = (s: Record<string, unknown> | null | undefined) => s?.variationsOn === true || s?.variationsOn === "true";

export function parseVariations(raw: unknown): { groups: VariationGroup[]; problem: string | null } {
  const groups: VariationGroup[] = [];
  const ls = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of ls.entries()) {
    const m = /^(.+?):\s*(.+)$/.exec(l);
    if (!m || /[<>]/.test(l)) return { groups, problem: `Line ${i + 1}: write the product, a colon and its versions, for example Castle Bounce House: Small = #12, Large = #13.` };
    const versions: Variation[] = [];
    for (const part of m[2].split(",")) {
      const v = /^\s*(.+?)\s*=\s*#(\d{1,9})\s*$/.exec(part);
      if (!v) return { groups, problem: `Line ${i + 1}: write each version as its name, = and # with its item number, for example Small = #12.` };
      versions.push({ label: v[1], productId: Number(v[2]) });
    }
    if (versions.length < 2) return { groups, problem: `Line ${i + 1}: a product needs at least two versions.` };
    groups.push({ product: m[1].trim(), versions });
  }
  return { groups, problem: null };
}
export const checkVariations = (v: string): string | null => parseVariations(v).problem;

/** The other versions of this item (switch Off, or not in a group = none). */
export function otherVersions(s: Record<string, unknown>, productId: number): Variation[] {
  if (!variationsOn(s)) return [];
  const g = parseVariations(s.itemVariations).groups.find((x) => x.versions.some((v) => v.productId === productId));
  return g ? g.versions.filter((v) => v.productId !== productId) : [];
}
