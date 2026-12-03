/**
 * New plan WF-8-4 / WF-10-1 (Website-First p.8, Dec 3, 2026): the day's packing list on Deliveries (switch packingListOn,
 * default Off): the items of the stops shown, added up, going out (deliveries) and coming back (pickups). No prices.
 */
export type PackLine = { name: string; qty: number };

/**
 * Main proof 3 (Dec 3, 2026; checklist A208, A247; switch packingListPartsOn, Off by default = today): the packing list
 * also shows what goes out with the items but is never on the customer's quote, pay page or invoice: the accessories
 * each item needs (Accessories Each Item Needs: a blower, stakes) and the items inside a package. A package's items are
 * numbered ("Party Pack 1. Maze", "Party Pack 2. Slide") in the order the Owner sets in packageContentsOrder, one
 * package a line (Party Pack: Maze, Slide), else by name (A247): the contents are a JSON list whose order is not kept
 * when saved, so the order has its own setting. Staff only. Read from the settings as written, whether or not the stock
 * switches are on (this only lists, it never counts stock).
 */
export async function withHiddenParts<T extends { orderId: number; productId: number; qty: number; name: string }>(items: T[]): Promise<{ orderId: number; qty: number; name: string }[]> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  if (s.packingListPartsOn !== true) return items;
  const { parseAccessoryNeeds } = await import("@/lib/accessory-needs");
  const needs = parseAccessoryNeeds(s.accessoryNeeds);
  let raw: unknown = {};
  try {
    raw = typeof s.packageContents === "string" ? (s.packageContents.trim() ? JSON.parse(s.packageContents) : {}) : (s.packageContents ?? {});
  } catch {
    raw = {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};
  const written = new Map<number, [number, number][]>(Object.entries(raw as Record<string, Record<string, unknown>>).map(([k, v]) => [Number(k), Object.entries(v ?? {}).map(([c, n]) => [Number(c), Number(n)] as [number, number])]));
  const orderOf = new Map<string, string[]>();
  for (const l of String(s.packageContentsOrder ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^(.+?):\s*(.+)$/.exec(l.trim());
    if (m) orderOf.set(m[1].trim().toLowerCase(), m[2].split(",").map((x) => x.trim().toLowerCase()));
  }
  const ids = new Set<number>();
  for (const it of items) {
    for (const n of needs.get(it.productId) ?? []) ids.add(n.accessoryProductId);
    for (const [c] of written.get(it.productId) ?? []) ids.add(c);
  }
  if (!ids.size) return items;
  const { db, schema } = await import("@/lib/db");
  const { inArray } = await import("drizzle-orm");
  const names = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, [...ids]))).map((p) => [p.id, p.name]));
  const out: { orderId: number; qty: number; name: string }[] = [...items];
  for (const it of items) {
    for (const n of needs.get(it.productId) ?? []) out.push({ orderId: it.orderId, qty: it.qty * n.qtyPerUnit, name: `${names.get(n.accessoryProductId) ?? "Accessory"} (with ${it.name})` });
    const want = orderOf.get(it.name.trim().toLowerCase()) ?? [];
    const rank = (c: number) => {
      const i = want.indexOf(String(names.get(c) ?? "").trim().toLowerCase());
      return i < 0 ? want.length : i;
    };
    const parts = [...(written.get(it.productId) ?? [])].sort((a, b) => rank(a[0]) - rank(b[0]) || String(names.get(a[0]) ?? "").localeCompare(String(names.get(b[0]) ?? "")));
    parts.forEach(([c, u], i) => out.push({ orderId: it.orderId, qty: it.qty * u, name: `${it.name} ${i + 1}. ${names.get(c) ?? "Item"}` }));
  }
  return out;
}

export function packingTotals(stops: { o: { id: number }; stop: "delivery" | "pickup" }[], items: { orderId: number; qty: number; name: string }[]): { out: PackLine[]; back: PackLine[] } {
  const sum = (kind: "delivery" | "pickup") => {
    const m = new Map<string, number>();
    for (const { o, stop } of stops) if (stop === kind) for (const it of items) if (it.orderId === o.id) m.set(it.name, (m.get(it.name) ?? 0) + it.qty);
    return [...m].map(([name, qty]) => ({ name, qty })).sort((a, b) => a.name.localeCompare(b.name));
  };
  return { out: sum("delivery"), back: sum("pickup") };
}
