import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

/**
 * Integration test against a real Postgres (DATABASE_URL; the "Race tests" job's throwaway database). Skipped without one.
 * New plan WF-5-11 (Dec 3, 2026): a blocked-dates entry takes the same locks and the same count a booking does, so a
 * block and a booking racing for the last unit never both get it.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("blocked dates and bookings race for the last unit (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { reserveItem } = await import("@/lib/orders");
  const { addStockBlock } = await import("@/lib/stock-blocks");
  const { checkBookable } = await import("@/lib/availability");
  const { saveSetting, getSettings } = await import("@/lib/settings");
  const created: number[] = [];
  let productId = 0;
  const wasOn = (await getSettings() as unknown as Record<string, unknown>).stockBlocksOn === true;

  afterAll(async () => {
    await saveSetting("stockBlocksOn" as never, wasOn as never);
    if (productId) await db.delete(schema.stockBlocks).where(eq(schema.stockBlocks.productId, productId));
    if (created.length) await db.delete(schema.orders).where(inArray(schema.orders.id, created));
    if (productId) await db.delete(schema.products).where(eq(schema.products.id, productId));
    await closeDb();
  });

  it("only one of a block and several bookings gets the last unit", async () => {
    await saveSetting("stockBlocksOn" as never, true as never);
    const [cat] = await db.select().from(schema.categories).limit(1);
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "TEST block race", priceCents: 1000, quantity: 1, active: true }).returning();
    productId = p.id;
    // several rounds, with the block sent first and last, so a missing lock shows up
    // Tuesdays a week apart (no Shabbos, no Friday booking held over Shabbos, no shared pickup morning)
    const days = ["2027-08-03", "2027-08-10", "2027-08-17", "2027-08-24", "2027-08-31", "2027-09-07", "2027-09-14", "2027-09-21"];
    for (let round = 0; round < days.length; round++) {
      const date = days[round];
      const block = () => addStockBlock({ productId: p.id, qty: 1, fromDate: date, toDate: date, reason: "Repair" }, null);
      const book = () => reserveItem({ productId: p.id, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: new Date(Date.now() + 60_000) });
      const calls = round % 2 ? [book(), book(), block(), book()] : [block(), book(), book(), book()];
      const results = (await Promise.all(calls)) as { ok: boolean; orderId?: number; id?: number }[];
      for (const r of results) if (r.ok && r.orderId) created.push(r.orderId);
      expect(results.filter((r) => r.ok).length, date).toBe(1);
      expect(await checkBookable(p.id, 1, date)).toBe(0);
    }
  });
});
