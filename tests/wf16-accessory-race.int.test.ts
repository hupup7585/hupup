import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

/**
 * New plan Main, WF-16 (plan item 8): against a real Postgres (DATABASE_URL), bookings of two different bounce houses
 * and a booking of the blower itself race for the last blower: exactly one wins (the blower is locked with the houses).
 * Skipped without a database.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("accessory stock races (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { createOrderWithItems, reserveItem } = await import("@/lib/orders");
  const { saveSetting, rawSetting } = await import("@/lib/settings");
  const created: number[] = [];
  const products: number[] = [];
  // read in beforeAll, never while the tests are listed (the file is listed even when skipped without a database)
  let wasOn: unknown;
  let wasNeeds: unknown;
  beforeAll(async () => {
    wasOn = await rawSetting("accessoryStockCheck");
    wasNeeds = await rawSetting("accessoryNeeds");
  });

  afterAll(async () => {
    await saveSetting("accessoryStockCheck" as never, wasOn as never);
    await saveSetting("accessoryNeeds" as never, wasNeeds as never);
    if (created.length) await db.delete(schema.orders).where(inArray(schema.orders.id, created));
    if (products.length) await db.delete(schema.products).where(inArray(schema.products.id, products));
    await closeDb();
  });

  async function item(name: string, quantity: number) {
    let [cat] = await db.select().from(schema.categories).limit(1);
    if (!cat) [cat] = await db.insert(schema.categories).values({ name: "TEST race", ivrDigit: 9, sortOrder: 99, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `TEST ${name} ${Date.now()}`, priceCents: 1000, quantity, active: true }).returning();
    products.push(p.id);
    return p.id;
  }
  const hold = () => new Date(Date.now() + 60_000);

  it("two houses and a blower booking race for the last blower: exactly one wins", async () => {
    const blower = await item("blower", 1);
    const houseA = await item("house a", 5);
    const houseB = await item("house b", 5);
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [houseA]: [{ accessoryProductId: blower, qtyPerUnit: 1 }], [houseB]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
    await saveSetting("accessoryStockCheck" as never, true as never);
    for (const [date, pickup] of [["2027-12-13", "2027-12-14"], ["2027-12-14", "2027-12-15"], ["2027-12-15", "2027-12-16"]]) {
      const results = await Promise.all([
        createOrderWithItems({ items: [{ productId: houseA, qty: 1 }], eventDate: date, pickupDate: pickup, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
        reserveItem({ productId: houseB, qty: 1, eventDate: date, pickupDate: pickup, channel: "PHONE", holdExpiresAt: hold() }),
        reserveItem({ productId: blower, qty: 1, eventDate: date, pickupDate: pickup, channel: "PHONE", holdExpiresAt: hold() }),
        createOrderWithItems({ items: [{ productId: houseB, qty: 1 }], eventDate: date, pickupDate: pickup, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
      ]);
      for (const r of results) if (r.ok) created.push(r.orderId);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "unavailable")).toBe(true);
      // clear the day for the next round
      await db.delete(schema.orders).where(inArray(schema.orders.id, created.splice(0)));
    }
  });
});
