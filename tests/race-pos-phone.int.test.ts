import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

/**
 * New plan, Main, item CR-18 / WF-22 (Website-First p6 §5, p10 test 7; Complete Rental p18 tests 1-2, test 6):
 * against a real Postgres (DATABASE_URL), several channels racing for the last unit: exactly one wins.
 * Skipped without a database; the GitHub "Race tests" job runs it on every push to the live branch.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("double booking races (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { reserveItem, createOrderWithItems, editOrderItems } = await import("@/lib/orders");
  const created: number[] = [];
  const products: number[] = [];

  afterAll(async () => {
    if (created.length) await db.delete(schema.orders).where(inArray(schema.orders.id, created));
    if (products.length) await db.delete(schema.products).where(inArray(schema.products.id, products));
    await closeDb();
  });

  async function oneUnit(name: string) {
    const [cat] = await db.select().from(schema.categories).limit(1);
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `TEST ${name} ${Date.now()}`, priceCents: 1000, quantity: 1, active: true }).returning();
    products.push(p.id);
    return p.id;
  }
  const hold = () => new Date(Date.now() + 60_000);

  it("Admin New Booking and phone callers race for the last unit: exactly one wins", async () => {
    const productId = await oneUnit("pos vs phone");
    const date = "2027-04-14";
    const results = await Promise.all([
      createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: date, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
      reserveItem({ productId, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: hold() }),
      reserveItem({ productId, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: hold() }),
      createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: date, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
    ]);
    for (const r of results) if (r.ok) created.push(r.orderId);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "unavailable")).toBe(true);
  });

  it("moving a booking to a date while a new booking takes that date: exactly one gets it", async () => {
    const productId = await oneUnit("date change");
    const first = await reserveItem({ productId, qty: 1, eventDate: "2027-04-20", channel: "PHONE", holdExpiresAt: hold() });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    created.push(first.orderId);
    const target = "2027-04-27";
    const [moved, fresh] = await Promise.all([
      editOrderItems(first.orderId, { items: [{ productId, qty: 1 }], eventDate: target, pickupDate: "2027-04-28" }),
      reserveItem({ productId, qty: 1, eventDate: target, channel: "PHONE", holdExpiresAt: hold() }),
    ]);
    if (fresh.ok) created.push(fresh.orderId);
    expect([moved.ok, fresh.ok].filter(Boolean)).toHaveLength(1);
    // the losing side keeps what it had: a refused move stays on its old date
    if (!moved.ok) expect((await db.select().from(schema.orders).where(eq(schema.orders.id, first.orderId)))[0].eventDate).toBe("2027-04-20");
  });

  it("twenty callers at once for two units: exactly two win", async () => {
    const [cat] = await db.select().from(schema.categories).limit(1);
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `TEST two units ${Date.now()}`, priceCents: 1000, quantity: 2, active: true }).returning();
    products.push(p.id);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => reserveItem({ productId: p.id, qty: 1, eventDate: "2027-05-05", channel: i % 2 ? "PHONE" : "WEB", holdExpiresAt: hold() })));
    for (const r of results) if (r.ok) created.push(r.orderId);
    expect(results.filter((r) => r.ok)).toHaveLength(2);
  });
});
