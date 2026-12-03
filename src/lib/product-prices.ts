import { and, asc, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO, todayISO } from "@/lib/dates";
import { getSettings } from "@/lib/settings";

/**
 * New plan WF-6-1 (Website-First p.7: "versioned item prices", Dec 3, 2026).
 *  - History (always on, audit only): every catalog price change is kept with the price, the day it applies from, who
 *    and when. Pricing still reads the item's price, so nothing changes for customers.
 *  - Scheduled prices (switch priceHistoryOn, default Off): the Owner sets a price that starts on a later day; the daily
 *    job applies it on that day (and Catalog applies any that are due when it opens). Booked orders keep their prices.
 */
export async function recordPriceChange(productId: number, priceCents: number, userId: number | null, reason: string | null = null) {
  await db.insert(schema.productPrices).values({ productId, priceCents, effectiveFrom: todayISO(), reason, createdBy: userId, appliedAt: new Date() });
}

export async function priceHistoryOn(): Promise<boolean> {
  return ((await getSettings()) as { priceHistoryOn?: unknown }).priceHistoryOn === true;
}

export type ScheduleInput = { productId: number; priceCents: number; effectiveFrom: string; reason: string };

export function scheduleProblem(s: ScheduleInput, today = todayISO()): string | null {
  if (!Number.isInteger(s.productId) || s.productId <= 0) return "Pick an item.";
  if (!Number.isInteger(s.priceCents) || s.priceCents < 0 || s.priceCents > 10_000_000) return "Enter the new price.";
  if (!isValidISO(s.effectiveFrom) || s.effectiveFrom <= today) return "Pick a day after today for the new price to start.";
  if (!s.reason.trim()) return "Enter the reason for the change.";
  return null;
}

export async function schedulePrice(s: ScheduleInput, userId: number | null): Promise<{ ok: true; id: number } | { ok: false; message: string }> {
  if (!(await priceHistoryOn())) return { ok: false, message: "Scheduled price changes are off (Settings)." };
  const problem = scheduleProblem(s);
  if (problem) return { ok: false, message: problem };
  const [p] = await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.id, s.productId));
  if (!p) return { ok: false, message: "Pick an item." };
  const [row] = await db.insert(schema.productPrices).values({ productId: s.productId, priceCents: s.priceCents, effectiveFrom: s.effectiveFrom, reason: s.reason.trim().slice(0, 300), createdBy: userId }).returning();
  await db.insert(schema.auditLog).values({ userId, action: "catalog.price_scheduled", entityType: "product", entityId: String(s.productId), after: { scheduleId: row.id, priceCents: s.priceCents, effectiveFrom: s.effectiveFrom, reason: row.reason } });
  return { ok: true, id: row.id };
}

export async function cancelScheduledPrice(id: number, userId: number | null): Promise<boolean> {
  const [row] = await db
    .update(schema.productPrices)
    .set({ cancelledAt: new Date(), cancelledBy: userId })
    .where(and(eq(schema.productPrices.id, id), isNull(schema.productPrices.appliedAt), isNull(schema.productPrices.cancelledAt)))
    .returning();
  if (!row) return false;
  await db.insert(schema.auditLog).values({ userId, action: "catalog.price_schedule_cancelled", entityType: "product", entityId: String(row.productId), before: { scheduleId: row.id, priceCents: row.priceCents, effectiveFrom: row.effectiveFrom } });
  return true;
}

/** Apply the scheduled prices that are due (only while the switch is on). The latest due one per item wins. */
export async function applyDuePrices(today = todayISO()): Promise<number> {
  if (!(await priceHistoryOn())) return 0;
  const due = await db
    .select()
    .from(schema.productPrices)
    .where(and(isNull(schema.productPrices.appliedAt), isNull(schema.productPrices.cancelledAt), lte(schema.productPrices.effectiveFrom, today)))
    .orderBy(asc(schema.productPrices.effectiveFrom), asc(schema.productPrices.id));
  const latest = new Map<number, (typeof due)[number]>();
  for (const r of due) latest.set(r.productId, r);
  let applied = 0;
  for (const [productId, r] of latest) {
    const [was] = await db.select({ priceCents: schema.products.priceCents, categoryId: schema.products.categoryId, sizeOrder: schema.products.sizeOrder }).from(schema.products).where(eq(schema.products.id, productId));
    // marked applied first, only if still open, so two runs at once apply it once
    const mine = await db
      .update(schema.productPrices)
      .set({ appliedAt: new Date() })
      .where(and(eq(schema.productPrices.id, r.id), isNull(schema.productPrices.appliedAt), isNull(schema.productPrices.cancelledAt)))
      .returning({ id: schema.productPrices.id });
    if (!mine.length || !was) continue;
    // earlier due ones for this item are superseded (kept, marked applied, never used)
    for (const older of due.filter((d) => d.productId === productId && d.id !== r.id))
      await db.update(schema.productPrices).set({ appliedAt: new Date() }).where(and(eq(schema.productPrices.id, older.id), isNull(schema.productPrices.appliedAt)));
    if (was.priceCents === r.priceCents) continue;
    await db.update(schema.products).set({ priceCents: r.priceCents }).where(eq(schema.products.id, productId));
    await db.insert(schema.auditLog).values({ userId: r.createdBy, action: "catalog.price_changed", entityType: "product", entityId: String(productId), before: { priceCents: was.priceCents }, after: { priceCents: r.priceCents, scheduleId: r.id, effectiveFrom: r.effectiveFrom } });
    // a price spoken inside phone recordings is flagged, as when the price is changed in Catalog
    const [cat] = await db.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, was.categoryId));
    if (cat) await (await import("@/lib/recording-flags")).linkedValueChanged(`product:${cat.name}:${was.sizeOrder ?? ""}`, was.priceCents, r.priceCents).catch(() => undefined);
    applied++;
  }
  return applied;
}

/** Scheduled prices still to come (not applied, not cancelled), soonest first, with the item name. */
export async function upcomingPrices(today = todayISO()) {
  return db
    .select({ id: schema.productPrices.id, productId: schema.productPrices.productId, name: schema.products.name, priceCents: schema.productPrices.priceCents, effectiveFrom: schema.productPrices.effectiveFrom, reason: schema.productPrices.reason })
    .from(schema.productPrices)
    .innerJoin(schema.products, eq(schema.products.id, schema.productPrices.productId))
    .where(and(isNull(schema.productPrices.appliedAt), isNull(schema.productPrices.cancelledAt), gt(schema.productPrices.effectiveFrom, today)))
    .orderBy(asc(schema.productPrices.effectiveFrom));
}

/** The latest price changes (applied), newest first. */
export async function recentPriceChanges(limit = 30) {
  return db
    .select({ id: schema.productPrices.id, name: schema.products.name, priceCents: schema.productPrices.priceCents, effectiveFrom: schema.productPrices.effectiveFrom, reason: schema.productPrices.reason, at: schema.productPrices.appliedAt })
    .from(schema.productPrices)
    .innerJoin(schema.products, eq(schema.products.id, schema.productPrices.productId))
    .where(and(isNull(schema.productPrices.cancelledAt), gt(schema.productPrices.id, 0)))
    .orderBy(desc(schema.productPrices.appliedAt), desc(schema.productPrices.id))
    .limit(limit);
}
