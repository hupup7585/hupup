/**
 * New plan P1-8 (Website-First p3-4 C, Customer App p1-2; Dec 3, 2026): public details on each item page: capacity,
 * age guidance, space needed, power, surface and anchoring, wet or dry, safety notes, what is included, add-ons,
 * how to get ready, and rental conditions. Off by default (siteItemDetailsOn). The details are the Owner's own words
 * (siteItemDetails), one block per item, blocks separated by a line with only ---:
 *     Castle Bounce House
 *     capacity: Up to 8 children at a time
 *     power: One outlet within 50 feet
 * A field left out shows nothing. The field names shown on the page are DRAFT labels until the Owner saves his own
 * (siteItemDetailLabels); the live site shows the details only with his labels. Staff-only facts (stock, cost, notes)
 * never come from here: these are only words the Owner chose to publish.
 */
export const ITEM_DETAIL_FIELDS = ["capacity", "age", "space", "power", "surface", "wetdry", "safety", "included", "addons", "prep", "conditions"] as const;
export type ItemDetailField = (typeof ITEM_DETAIL_FIELDS)[number];
export const DRAFT_ITEM_DETAIL_LABELS: Record<ItemDetailField, string> = {
  capacity: "Capacity",
  age: "Ages",
  space: "Space Needed",
  power: "Power",
  surface: "Surface and Anchoring",
  wetdry: "Wet or Dry",
  safety: "Safety",
  included: "Included",
  addons: "Add-Ons",
  prep: "Getting Ready",
  conditions: "Rental Conditions",
};

const isField = (f: string): f is ItemDetailField => (ITEM_DETAIL_FIELDS as readonly string[]).includes(f);
const blocks = (v: string) =>
  String(v ?? "")
    .replace(/\r/g, "")
    .split(/\n\s*---\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

export function parseItemDetails(v: string): Map<string, Partial<Record<ItemDetailField, string>>> {
  const out = new Map<string, Partial<Record<ItemDetailField, string>>>();
  for (const b of blocks(v)) {
    const [name, ...lines] = b.split("\n");
    const d: Partial<Record<ItemDetailField, string>> = {};
    for (const l of lines) {
      const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(l);
      if (m && isField(m[1])) d[m[1]] = m[2];
    }
    out.set(name.trim().toLowerCase(), d);
  }
  return out;
}

export function checkItemDetails(v: string): string | null {
  if (!String(v ?? "").trim()) return null;
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  for (const b of blocks(v)) {
    const [name, ...lines] = b.split("\n");
    if (!name.trim() || name.includes(":")) return `"${b.slice(0, 40)}": start each block with the item's name on its own line.`;
    for (const l of lines.filter((x) => x.trim())) {
      const m = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(l);
      if (!m || !isField(m[1])) return `"${name.trim()}": "${l.trim().slice(0, 30)}" should start with one of ${ITEM_DETAIL_FIELDS.join(", ")} and a colon.`;
      if (!m[2].trim() || m[2].length > 500) return `"${name.trim()}": ${m[1]} is 1 to 500 characters.`;
    }
  }
  return null;
}

export function parseItemDetailLabels(v: string): Partial<Record<ItemDetailField, string>> {
  const out: Partial<Record<ItemDetailField, string>> = {};
  for (const l of String(v ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(l);
    if (m && isField(m[1])) out[m[1]] = m[2];
  }
  return out;
}

export function checkItemDetailLabels(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  for (const l of t.replace(/\r/g, "").split("\n").filter((x) => x.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(l);
    if (!m || !isField(m[1])) return `"${l.slice(0, 30)}": write one of ${ITEM_DETAIL_FIELDS.join(", ")}, a colon, then the label.`;
    if (!m[2].trim() || m[2].length > 40) return `"${m[1]}": 1 to 40 characters.`;
  }
  return null;
}

/** The detail rows for one item's page, in a fixed order; [] = nothing to show. */
export function itemDetailRows(
  s: Record<string, unknown>,
  itemName: string,
  env: Record<string, string | undefined> = process.env,
): { field: ItemDetailField; label: string; text: string }[] {
  if (!(s.siteItemDetailsOn === true || s.siteItemDetailsOn === "on" || s.siteItemDetailsOn === "true")) return [];
  const ownLabels = String(s.siteItemDetailLabels ?? "").trim();
  if (!ownLabels && env.VERCEL_ENV === "production") return [];
  const labels = { ...DRAFT_ITEM_DETAIL_LABELS, ...parseItemDetailLabels(ownLabels) };
  const d = parseItemDetails(String(s.siteItemDetails ?? "")).get(itemName.trim().toLowerCase()) ?? {};
  return ITEM_DETAIL_FIELDS.filter((f) => d[f]).map((f) => ({ field: f, label: labels[f], text: d[f]! }));
}
