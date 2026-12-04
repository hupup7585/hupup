import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO, todayISO } from "@/lib/dates";

/**
 * Admin idea #9 (Dec 4, 2026): a price change for many items at once, starting on a chosen day. Switch
 * bulkPriceChangeOn (Off) and it uses the existing scheduled prices (priceHistoryOn must be on too): each item gets its
 * own scheduled price, which the daily job applies on that day. Booked orders keep their prices. Nothing changes today.
 * Options: a category or every item; up or down by a percent or a dollar amount; rounding (bulkPriceRound): none,
 * to the whole dollar, or to the nearest $5.
 */
export type BulkMode = "percent" | "amount";
export type BulkRound = "none" | "dollar" | "five";
export const BULK_ROUNDS: BulkRound[] = ["none", "dollar", "five"];
export type BulkInput = { categoryId: number; mode: BulkMode; value: number; round: BulkRound; effectiveFrom: string; reason: string };
export type BulkRow = { productId: number; name: string; fromCents: number; toCents: number };

export const bulkPriceOn = (st: Record<string, unknown>) => st.bulkPriceChangeOn === true && st.priceHistoryOn === true;
export const bulkRoundOf = (v: unknown): BulkRound => (BULK_ROUNDS.includes(v as BulkRound) ? (v as BulkRound) : "none");

export function newPrice(fromCents: number, mode: BulkMode, value: number, round: BulkRound): number {
  let c = mode === "percent" ? fromCents * (1 + value / 100) : fromCents + value * 100;
  if (round === "dollar") c = Math.round(c / 100) * 100;
  else if (round === "five") c = Math.round(c / 500) * 500;
  return Math.max(0, Math.round(c));
}

export function bulkProblem(b: BulkInput, today = todayISO()): string | null {
  if (b.mode !== "percent" && b.mode !== "amount") return "Choose percent or dollars.";
  if (!Number.isFinite(b.value) || b.value === 0) return "Enter how much to change the prices (use a minus sign to lower them).";
  if (b.mode === "percent" && (b.value < -90 || b.value > 200)) return "A percent change must be between -90 and 200.";
  if (b.mode === "amount" && Math.abs(b.value) > 10_000) return "A dollar change must be under $10,000.";
  if (!isValidISO(b.effectiveFrom) || b.effectiveFrom <= today) return "Pick a day after today for the new prices to start.";
  if (!b.reason.trim()) return "Enter the reason for the change.";
  return null;
}

/** The items and their new prices (items whose price would not change are left out). */
export async function bulkPreview(b: Pick<BulkInput, "categoryId" | "mode" | "value" | "round">): Promise<BulkRow[]> {
  const where = b.categoryId > 0 ? and(isNull(schema.products.trashedAt), eq(schema.products.categoryId, b.categoryId)) : isNull(schema.products.trashedAt);
  const rows = await db.select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents }).from(schema.products).where(where);
  return rows
    .map((p) => ({ productId: p.id, name: p.name, fromCents: p.priceCents, toCents: newPrice(p.priceCents, b.mode, b.value, b.round) }))
    .filter((r) => r.toCents !== r.fromCents)
    .sort((a, b2) => a.name.localeCompare(b2.name));
}

/** Schedule every new price (one scheduled price per item, through the existing scheduler). */
export async function scheduleBulk(st: Record<string, unknown>, b: BulkInput, userId: number | null): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  if (!bulkPriceOn(st)) return { ok: false, message: "Bulk price changes are off (Settings). Scheduled prices must be on too." };
  const problem = bulkProblem(b);
  if (problem) return { ok: false, message: problem };
  const rows = await bulkPreview(b);
  if (!rows.length) return { ok: false, message: "No price would change." };
  const { schedulePrice } = await import("@/lib/product-prices");
  // deep audit: a second press (double tap, Back and send again) must not schedule the same price twice
  const open = await db.select({ productId: schema.productPrices.productId, priceCents: schema.productPrices.priceCents }).from(schema.productPrices).where(and(eq(schema.productPrices.effectiveFrom, b.effectiveFrom), isNull(schema.productPrices.appliedAt), isNull(schema.productPrices.cancelledAt)));
  const already = new Set(open.map((o) => `${o.productId}:${o.priceCents}`));
  let count = 0;
  for (const r of rows) {
    if (already.has(`${r.productId}:${r.toCents}`)) continue;
    const x = await schedulePrice({ productId: r.productId, priceCents: r.toCents, effectiveFrom: b.effectiveFrom, reason: b.reason }, userId);
    if (x.ok) count++;
  }
  if (!count) return { ok: false, message: "These prices were already scheduled for that day." };
  await db.insert(schema.auditLog).values({ userId, action: "catalog.bulk_price_scheduled", entityType: "product", entityId: b.categoryId > 0 ? `category:${b.categoryId}` : "all", after: { ...b, count } });
  return { ok: true, count };
}
