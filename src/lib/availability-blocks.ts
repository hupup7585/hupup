import { and, asc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, isValidISO, longDate } from "@/lib/dates";
import { blocksOn, freeOnDay, sharedUsage } from "@/lib/availability";
import { lockStock } from "@/lib/stock-lock";

/*
 * New plan Main, WF-18 + WF-25 (Website-First p6 §5): dated availability blocks.
 *  - The Owner (or a role the Owner allowed on the Availability Blocks screen) takes N units of an item out for a date
 *    range (both days included), with a reason ("torn seam"). Any item, with or without tracked units.
 *  - While the availabilityBlocksOn switch is on, getUsage counts them like units out on those days, so every count and
 *    the locked booking step see that many fewer; items in the same stock group or laser pool lose them too. Off: the
 *    rows are kept and nothing counts them.
 *  - Adding a block takes the same stock locks a booking takes, so a block and a booking can never both take the last
 *    unit: while the switch is on, a block that needs units a booking already has is refused.
 *  - Every add and end writes the audit log (who, when, why). Nothing is ever deleted: removing a block ends it.
 */

export type AvailabilityBlock = typeof schema.availabilityBlocks.$inferSelect;
type Who = { userId: number | null };

export class BlockError extends Error {}

export type AddBlockInput = { productId: number; qty: number; startDate: string; endDate: string; reason: string };

export async function addBlock(input: AddBlockInput, who: Who): Promise<AvailabilityBlock> {
  const reason = String(input.reason ?? "").trim();
  const startDate = String(input.startDate ?? "").trim();
  const endDate = String(input.endDate ?? "").trim();
  const qty = Number(input.qty);
  const productId = Number(input.productId);
  if (!Number.isInteger(productId) || productId <= 0) throw new BlockError("Please choose the item to block.");
  if (!isValidISO(startDate)) throw new BlockError("Please enter a start date.");
  if (!isValidISO(endDate)) throw new BlockError("Please enter an end date.");
  if (endDate < startDate) throw new BlockError("The end date can't be before the start date.");
  if (!Number.isInteger(qty) || qty < 1) throw new BlockError("Please block at least 1 unit (a whole number).");
  if (!reason) throw new BlockError("Please give a reason for the block (for example, torn seam).");

  return db.transaction(async (tx) => {
    // The same locks a booking takes (the item, its stock group, the laser pools), in the same order
    await lockStock(tx, [productId]);
    const [p] = await tx.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.id, productId));
    if (!p) throw new BlockError("That item wasn't found.");
    if (qty > p.quantity) throw new BlockError(`${p.name} has ${p.quantity} in total, so you can block ${p.quantity} or fewer.`);
    if (await blocksOn(tx)) {
      // Bookings (and blocks) already on these days keep their units: refuse a block that would need them
      const usage = await sharedUsage(productId, startDate, endDate, tx);
      for (let d = startDate; d <= endDate; d = addDays(d, 1)) {
        const free = freeOnDay(p.quantity, usage, productId, d);
        if (free < qty) throw new BlockError(`Only ${free} of ${p.name} ${free === 1 ? "is" : "are"} free on ${longDate(d)}; bookings or other blocks have the rest. Block ${free} or fewer, or move a booking first.`);
      }
    }
    const [row] = await tx.insert(schema.availabilityBlocks).values({ productId, qty, startDate, endDate, reason, createdBy: who.userId ?? null }).returning();
    await tx.insert(schema.auditLog).values({
      userId: who.userId ?? null,
      action: "availability_block.added",
      entityType: "availability_block",
      entityId: String(row.id),
      after: { productId, item: p.name, qty, startDate, endDate, reason },
    });
    return row;
  });
}

/** End (remove) a block: it stops counting at once and is kept with who ended it, when and why. */
export async function endBlock(blockId: number, who: Who, reason = ""): Promise<AvailabilityBlock> {
  const id = Number(blockId);
  if (!Number.isInteger(id) || id <= 0) throw new BlockError("That block wasn't found.");
  const why = String(reason ?? "").trim();
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(schema.availabilityBlocks).where(eq(schema.availabilityBlocks.id, id)).for("update");
    if (!b) throw new BlockError("That block wasn't found.");
    if (b.endedAt) throw new BlockError("That block has already ended.");
    const [row] = await tx
      .update(schema.availabilityBlocks)
      .set({ endedAt: new Date(), endedBy: who.userId ?? null, endedReason: why || null })
      .where(and(eq(schema.availabilityBlocks.id, id), isNull(schema.availabilityBlocks.endedAt)))
      .returning();
    await tx.insert(schema.auditLog).values({
      userId: who.userId ?? null,
      action: "availability_block.ended",
      entityType: "availability_block",
      entityId: String(id),
      before: { productId: b.productId, qty: b.qty, startDate: b.startDate, endDate: b.endDate, reason: b.reason },
      after: { ended: true, reason: why },
    });
    return row;
  });
}

/**
 * Blocks (open and ended, newest dates last) for one item or all, that touch the range when one is given. `active` is
 * false once a block has ended.
 */
export async function listBlocks(productId?: number, from?: string, to?: string): Promise<(AvailabilityBlock & { active: boolean })[]> {
  const t = schema.availabilityBlocks;
  const where: SQL[] = [];
  if (productId) where.push(eq(t.productId, productId));
  if (to) where.push(lte(t.startDate, to));
  if (from) where.push(gte(t.endDate, from));
  const rows = await db
    .select()
    .from(t)
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(t.startDate), asc(t.id));
  return rows.map((r) => ({ ...r, active: !r.endedAt }));
}

/** Units of this item taken out by open blocks on this day (the blocks themselves, whether or not the switch is on). */
export async function blockedQty(productId: number, date: string): Promise<number> {
  const r = await db.execute(sql`
    SELECT coalesce(SUM(qty), 0)::int AS n FROM availability_blocks
    WHERE product_id = ${productId} AND ended_at IS NULL AND start_date <= ${date}::date AND end_date >= ${date}::date`);
  return Number((r.rows[0] as { n?: number } | undefined)?.n ?? 0);
}
