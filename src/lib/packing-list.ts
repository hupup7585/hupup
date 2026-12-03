/**
 * New plan WF-8-4 / WF-10-1 (Website-First p.8, Dec 3, 2026): the day's packing list on Deliveries (switch packingListOn,
 * default Off): the items of the stops shown, added up, going out (deliveries) and coming back (pickups). No prices.
 */
export type PackLine = { name: string; qty: number };

export function packingTotals(stops: { o: { id: number }; stop: "delivery" | "pickup" }[], items: { orderId: number; qty: number; name: string }[]): { out: PackLine[]; back: PackLine[] } {
  const sum = (kind: "delivery" | "pickup") => {
    const m = new Map<string, number>();
    for (const { o, stop } of stops) if (stop === kind) for (const it of items) if (it.orderId === o.id) m.set(it.name, (m.get(it.name) ?? 0) + it.qty);
    return [...m].map(([name, qty]) => ({ name, qty })).sort((a, b) => a.name.localeCompare(b.name));
  };
  return { out: sum("delivery"), back: sum("pickup") };
}
