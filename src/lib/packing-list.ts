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

/**
 * WF-119 (Website-First p7 §5, Main proof part 1, Dec 3, 2026): required accessories in the pick and pack list. With
 * the Owner's switch packingListAccessoriesOn (default Off = today's list) and the accessory needs in effect
 * (accessoryStockCheck on, WF-16), each booked item adds its required accessories (for example 1 blower a bounce
 * house) to its order's lines, so the packing list counts them too. The same needs the availability check uses.
 */
export const packingListAccessoriesOn = (s: Record<string, unknown>) => s.packingListAccessoriesOn === true || s.packingListAccessoriesOn === "true";

export function withRequiredAccessories<T extends { orderId: number; qty: number; name: string; productId: number }>(
  items: T[],
  needs: Map<number, { accessoryProductId: number; qtyPerUnit: number }[]> | null,
  nameOf: (productId: number) => string | undefined,
): { orderId: number; qty: number; name: string }[] {
  const out: { orderId: number; qty: number; name: string }[] = items.map((i) => ({ orderId: i.orderId, qty: i.qty, name: i.name }));
  if (!needs) return out;
  for (const i of items) for (const n of needs.get(i.productId) ?? []) out.push({ orderId: i.orderId, qty: i.qty * n.qtyPerUnit, name: nameOf(n.accessoryProductId) ?? `Item ${n.accessoryProductId}` });
  return out;
}
