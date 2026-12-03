/**
 * New plan A458 (Dec 3, 2026): the setup surface and the free accessories each surface needs (no database; safe for the
 * settings list). The database part is src/lib/surface-accessories.ts.
 *
 * The setting surfaceAccessoryRules holds one rule per line:
 *   grass: Stakes x4 per bounce house
 *   concrete: Sandbags x4 per bounce house
 *   indoor: no stakes
 * A rule may list several accessories, separated by commas or semicolons ("sand: Stakes x6 per bounce house, Sandbags x2").
 * "per <item kind>" counts the order's units whose item or category name matches (bounce house matches the category
 * Bounce Houses); no "per" = once per order. "no <anything>" = nothing for that surface. The accessory name is a Catalog
 * item name (stakes, sandbags, a blower), matched without capitals or a plural s.
 */
export const SURFACES = ["grass", "concrete", "indoor", "sand", "other"] as const;
export type Surface = (typeof SURFACES)[number];
/** Staff labels (Admin only; Title Case). */
export const SURFACE_LABEL: Record<Surface, string> = { grass: "Grass", concrete: "Concrete or Asphalt", indoor: "Indoor", sand: "Sand", other: "Other" };

/** "Grass", "concrete or asphalt", "asphalt", "Indoors", "pavers" -> the surface key; null = not a surface. */
export function surfaceOf(v: unknown): Surface | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if ((SURFACES as readonly string[]).includes(s)) return s as Surface;
  if (/^(concrete|asphalt|concrete or asphalt|concrete, asphalt or pavers|pavers|blacktop|pavement)$/.test(s)) return "concrete";
  if (/^(indoors?|inside)$/.test(s)) return "indoor";
  if (/^(lawn|grass lawn)$/.test(s)) return "grass";
  return null;
}

export type SurfaceItem = { accessory: string; qty: number; per: string | null };
export type SurfaceRules = Map<Surface, SurfaceItem[]>;

const ITEM = /^(.+?)\s+x\s*(\d{1,3})(?:\s+per\s+(.+))?$/i;

/** One rule line -> its surface and items; a string = what is wrong with it. */
function parseLine(line: string): { surface: Surface; items: SurfaceItem[] } | string {
  const m = /^([^:]+):\s*(.*)$/.exec(line.trim());
  if (!m) return `"${line.trim()}": write the surface, a colon, then the accessories (for example grass: Stakes x4 per bounce house).`;
  const surface = surfaceOf(m[1]);
  if (!surface) return `"${m[1].trim()}" is not a surface. Use grass, concrete, asphalt, indoor, sand or other.`;
  const items: SurfaceItem[] = [];
  for (const part of m[2].split(/[,;]/).map((p) => p.trim()).filter(Boolean)) {
    if (/^no\b/i.test(part) || /^nothing$/i.test(part)) continue;
    const it = ITEM.exec(part);
    if (!it || Number(it[2]) < 1) return `"${part}": write the accessory, x and how many (for example Stakes x4 per bounce house), or no stakes.`;
    if (/[<>]/.test(part)) return "Plain words only (no < or >).";
    const per = it[3]?.trim().toLowerCase() ?? null;
    items.push({ accessory: it[1].trim(), qty: Number(it[2]), per: per === "order" || per === "booking" ? null : per });
  }
  return { surface, items };
}

/** Read the setting; bad lines are left out (never throws). A later line for the same surface adds to it. */
export function parseSurfaceRules(raw: unknown): SurfaceRules {
  const out: SurfaceRules = new Map();
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const r = parseLine(line);
    if (typeof r === "string") continue;
    out.set(r.surface, [...(out.get(r.surface) ?? []), ...r.items]);
  }
  return out;
}

/** The Admin rule for surfaceAccessoryRules (null = fine). */
export function surfaceRulesRule(v: string): string | null {
  for (const line of v.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const r = parseLine(line);
    if (typeof r === "string") return r;
  }
  return null;
}

/** Lower case, single spaces, each word without a plural s ("Bounce Houses" = "bounce house"). */
export const nameKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("es") && /(?:ss|sh|ch|x|z)es$/.test(w) ? w.slice(0, -2) : w.length > 2 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");

/** Whether an order line counts for "per <kind>": the kind's words appear in its item name or its category name. */
export function lineMatches(per: string, itemName: string, categoryName: string): boolean {
  const k = ` ${nameKey(per)} `;
  return ` ${nameKey(itemName)} `.includes(k) || ` ${nameKey(categoryName)} `.includes(k);
}

/** A saved accessory on an order (event details, key surfaceAccessories). No price: the accessories are free. */
export type SavedAccessory = { productId: number; name: string; qty: number };

export function savedAccessories(eventDetails: unknown): SavedAccessory[] {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  const list = Array.isArray(d.surfaceAccessories) ? d.surfaceAccessories : [];
  return list
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .filter((x) => Number.isInteger(Number(x.productId)) && Number(x.productId) > 0 && Number.isInteger(Number(x.qty)) && Number(x.qty) > 0)
    .map((x) => ({ productId: Number(x.productId), name: String(x.name ?? "").slice(0, 80), qty: Number(x.qty) }));
}

/**
 * The line on the driver's stop and the order page: "Surface Accessories (Grass): 8 × Stakes" ("" = no surface picked
 * through this feature). Names and counts only, never a price.
 */
export function surfaceStopLine(eventDetails: unknown): string {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  const s = surfaceOf(d.surfaceKey);
  if (!s) return "";
  const acc = savedAccessories(eventDetails);
  return `Surface Accessories (${SURFACE_LABEL[s]}): ${acc.length ? acc.map((a) => `${a.qty} × ${a.name}`).join(", ") : "None"}`;
}
