import { and, asc, desc, eq, gte, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO } from "@/lib/dates";

/**
 * New plan (Website-First p.6, inventory, Dec 3, 2026): the Owner blocks some of an item's units for a range of days
 * (repair, maintenance, private use). While the switch stockBlocksOn is on, the stock count (getUsage) treats them as out
 * on every blocked day, everywhere: New Booking, the calendar, the phone line and the website. A block is ended, never
 * deleted, and every add and end is in the Activity log.
 */
export type StockBlockInput = { productId: number; qty: number; fromDate: string; toDate: string; reason: string };

export function stockBlockProblem(b: StockBlockInput): string | null {
  if (!Number.isInteger(b.productId) || b.productId <= 0) return "Pick an item.";
  if (!Number.isInteger(b.qty) || b.qty < 1 || b.qty > 1000) return "Enter how many units are blocked (1 or more).";
  if (!isValidISO(b.fromDate) || !isValidISO(b.toDate)) return "Enter the first and last blocked day.";
  if (b.toDate < b.fromDate) return "The last day is before the first day.";
  if (!b.reason.trim()) return "Enter the reason (for example: repair, maintenance, private use).";
  return null;
}

export async function addStockBlock(b: StockBlockInput, userId: number | null): Promise<{ ok: true; id: number } | { ok: false; message: string }> {
  const problem = stockBlockProblem(b);
  if (problem) return { ok: false, message: problem };
  const [p] = await db.select({ id: schema.products.id, quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.id, b.productId));
  if (!p) return { ok: false, message: "Pick an item." };
  /* The same locks a booking takes (the item, its stock group and the shared laser packs), in one transaction, and the
     same count: units a booking (or a hold, or another block) already has on any of these days are never blocked, so a
     block and a booking can never both take the last unit. */
  return db.transaction(async (tx) => {
    const { lockStock } = await import("@/lib/stock-lock");
    const { checkBookable } = await import("@/lib/availability");
    await lockStock(tx as never, [b.productId]);
    // Main's audit (Dec 3, 2026): every day from the first through the last is checked (the day after the last day is
    // passed as the "pickup", which is never checked itself); no cleaning days or accessories for a block
    const { addDays } = await import("@/lib/dates");
    const free = await checkBookable(b.productId, p.quantity, b.fromDate, tx as never, addDays(b.toDate, 1), { block: true });
    if (free < b.qty) return { ok: false as const, message: free > 0 ? `Only ${free} can be blocked on those days; the rest are already booked or blocked.` : "None can be blocked on those days; they are already booked or blocked." };
    const [row] = await tx.insert(schema.stockBlocks).values({ productId: b.productId, qty: b.qty, fromDate: b.fromDate, toDate: b.toDate, reason: b.reason.trim().slice(0, 300), createdBy: userId }).returning();
    await tx.insert(schema.auditLog).values({ userId, action: "stock.block_added", entityType: "product", entityId: String(b.productId), after: { blockId: row.id, qty: b.qty, fromDate: b.fromDate, toDate: b.toDate, reason: row.reason } });
    return { ok: true as const, id: row.id };
  });
}

export async function endStockBlock(id: number, userId: number | null): Promise<boolean> {
  const [row] = await db.update(schema.stockBlocks).set({ endedAt: new Date(), endedBy: userId }).where(and(eq(schema.stockBlocks.id, id), isNull(schema.stockBlocks.endedAt))).returning();
  if (!row) return false;
  await db.insert(schema.auditLog).values({ userId, action: "stock.block_ended", entityType: "product", entityId: String(row.productId), before: { blockId: row.id, qty: row.qty, fromDate: row.fromDate, toDate: row.toDate, reason: row.reason } });
  return true;
}

/** Blocks that are not ended and not over yet (last day today or later), soonest first. */
export async function currentStockBlocks(today: string) {
  return db
    .select({ id: schema.stockBlocks.id, productId: schema.stockBlocks.productId, name: schema.products.name, qty: schema.stockBlocks.qty, fromDate: schema.stockBlocks.fromDate, toDate: schema.stockBlocks.toDate, reason: schema.stockBlocks.reason })
    .from(schema.stockBlocks)
    .innerJoin(schema.products, eq(schema.products.id, schema.stockBlocks.productId))
    .where(and(isNull(schema.stockBlocks.endedAt), gte(schema.stockBlocks.toDate, today)))
    .orderBy(asc(schema.stockBlocks.fromDate), desc(schema.stockBlocks.id));
}
