import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

/**
 * New plan Main, CR-2 (plan item 9): against a real Postgres (DATABASE_URL), two packages that share the only maze and
 * a booking of the maze itself race for it: exactly one wins (the maze is locked with the packages). Skipped without a
 * database.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("package races (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { createOrderWithItems, reserveItem } = await import("@/lib/orders");
  const { saveSetting, rawSetting } = await import("@/lib/settings");
  const created: number[] = [];
  const products: number[] = [];
  // read in beforeAll, never while the tests are listed (the file is listed even when skipped without a database)
  let wasOn: unknown;
  let wasContents: unknown;
  beforeAll(async () => {
    wasOn = await rawSetting("packagesOn");
    wasContents = await rawSetting("packageContents");
  });

  afterAll(async () => {
    await saveSetting("packagesOn" as never, wasOn as never);
    await saveSetting("packageContents" as never, wasContents as never);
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

  it("two packages and a maze booking race for the only maze: exactly one wins", async () => {
    const maze = await item("maze", 1);
    const house = await item("house", 5);
    const packA = await item("party pack", 0);
    const packB = await item("fun pack", 0);
    await saveSetting("packageContents" as never, JSON.stringify({ [packA]: { [maze]: 1, [house]: 2 }, [packB]: { [maze]: 1 } }) as never);
    await saveSetting("packagesOn" as never, true as never);
    for (const [date, pickup] of [["2027-12-13", "2027-12-14"], ["2027-12-14", "2027-12-15"], ["2027-12-15", "2027-12-16"]]) {
      const results = await Promise.all([
        createOrderWithItems({ items: [{ productId: packA, qty: 1 }], eventDate: date, pickupDate: pickup, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
        reserveItem({ productId: packB, qty: 1, eventDate: date, pickupDate: pickup, channel: "PHONE", holdExpiresAt: hold() }),
        reserveItem({ productId: maze, qty: 1, eventDate: date, pickupDate: pickup, channel: "PHONE", holdExpiresAt: hold() }),
        createOrderWithItems({ items: [{ productId: packB, qty: 1 }], eventDate: date, pickupDate: pickup, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
      ]);
      for (const r of results) if (r.ok) created.push(r.orderId);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "unavailable")).toBe(true);
      await db.delete(schema.orders).where(inArray(schema.orders.id, created.splice(0)));
    }
  });
});
