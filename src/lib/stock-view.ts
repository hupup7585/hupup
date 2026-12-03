import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { applyLaserPools, getUsage, laserPoolInfo, parseStockBuffers } from "@/lib/availability";
import { getSettings } from "@/lib/settings";

/**
 * New plan WF-5-9 (Website-First p.6: "a stock view of total, booked, held, unavailable and available per item and day",
 * Dec 3, 2026). Read only, behind the switch stockViewOn (default Off). The numbers come from the same stock count the
 * bookings use, so "Free" is exactly what can still be booked that day.
 */
export type StockCell = { owned: number; booked: number; held: number; kept: number; free: number };
export type StockRow = { productId: number; name: string; days: StockCell[] };

export async function stockView(from: string, days = 14): Promise<{ days: string[]; rows: StockRow[] }> {
  const to = addDays(from, days - 1);
  const dayList = Array.from({ length: days }, (_, i) => addDays(from, i));
  const products = await db.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity, stockGroup: schema.products.stockGroup }).from(schema.products).where(and(eq(schema.products.active, true), isNull(schema.products.trashedAt))).orderBy(asc(schema.products.sortOrder), asc(schema.products.name));
  const usage = await getUsage(from, to);
  const laser = await laserPoolInfo();
  applyLaserPools(usage, laser); // shared laser packs, as the bookings count them
  // Audit (Main, Dec 3, 2026): items that share units (one stock group) are free by the whole group's use, as
  // checkBookable counts them (sharedUsage); "Booked" stays the item's own. Laser items are counted by their pools above.
  const groupOf = new Map<string, number[]>();
  for (const p of products) if (p.stockGroup && !laser.items.has(p.id)) groupOf.set(p.stockGroup, [...(groupOf.get(p.stockGroup) ?? []), p.id]);
  const groupIds = [...new Set([...groupOf.keys()])];
  if (groupIds.length) {
    // members that are off still hold units on the days they are booked (getUsage counts every product given)
    const all = await db.select({ id: schema.products.id, g: schema.products.stockGroup }).from(schema.products);
    for (const r of all) if (r.g && groupOf.has(r.g) && !groupOf.get(r.g)!.includes(r.id)) groupOf.get(r.g)!.push(r.id);
    const extra = [...groupOf.values()].flat().filter((id) => !products.some((p) => p.id === id));
    if (extra.length) for (const [id, m] of await getUsage(from, to, extra)) usage.set(id, m);
  }
  const groupUsed = (p: { id: number; stockGroup: string | null }, d: string) => {
    const ids = p.stockGroup && groupOf.get(p.stockGroup)?.includes(p.id) ? groupOf.get(p.stockGroup)! : [p.id];
    return ids.reduce((n, id) => {
      const u = usage.get(id)?.get(d);
      return n + (u ? u.event + (u.between ?? 0) : 0);
    }, 0);
  };
  // blocked dates and spare units, shown apart from bookings (both are already inside the count while their switch is on)
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const kept = new Map<string, number>();
  if (st.stockBlocksOn === true) {
    const blocks = await db.select().from(schema.stockBlocks).where(and(isNull(schema.stockBlocks.endedAt), lte(schema.stockBlocks.fromDate, to), gte(schema.stockBlocks.toDate, from)));
    for (const b of blocks) for (const d of dayList) if (d >= b.fromDate && d <= b.toDate) kept.set(`${b.productId}|${d}`, (kept.get(`${b.productId}|${d}`) ?? 0) + b.qty);
  }
  if (st.stockBufferOn === true) for (const [id, n] of parseStockBuffers(st.stockBuffers)) for (const d of dayList) kept.set(`${id}|${d}`, (kept.get(`${id}|${d}`) ?? 0) + n);
  const rows = products.map((p) => ({
    productId: p.id,
    name: p.name,
    days: dayList.map((d) => {
      const u = usage.get(p.id)?.get(d);
      // WF-19 (blockPickupDay On): the pickup day's units are inside `between` (a cart hold's also in `held`), so Free and
      // Booked match the booking check on that day too; Off = as today
      const used = u ? u.event + (u.between ?? 0) : 0;
      const k = kept.get(`${p.id}|${d}`) ?? 0;
      const held = u?.held ?? 0;
      return { owned: p.quantity, booked: Math.max(0, used - k - held), held, kept: k, free: Math.max(0, p.quantity - groupUsed(p, d)) };
    }),
  }));
  return { days: dayList, rows };
}
