import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

/**
 * CR-11: against a real Postgres (DATABASE_URL; the "Race tests" job's throwaway database). Skipped without one.
 * Two staff moving two different orders onto the last unit at the same moment (Edit Order / Weather Day move, both
 * editOrderItems): exactly one move wins, and the other order stays on its old days with its items.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("two orders moved onto the last unit at once (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { createOrderWithItems, editOrderItems } = await import("@/lib/orders");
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
  async function book(productId: number, eventDate: string, pickupDate: string) {
    const r = await createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate, pickupDate, channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
    created.push(r.orderId);
    return r.orderId;
  }
  const dates = async (id: number) => {
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    return { eventDate: o.eventDate, pickupDate: o.pickupDate };
  };

  it("two moves onto the same last unit: exactly one wins, the other keeps its old day", async () => {
    const productId = await oneUnit("cr11 move race");
    // several rounds (Tuesdays a week apart), the order of the two calls swapped every round
    const rounds = [
      { a: "2027-10-05", b: "2027-10-12", target: "2027-10-19" },
      { a: "2027-10-26", b: "2027-11-02", target: "2027-11-09" },
      { a: "2027-11-16", b: "2027-11-23", target: "2027-11-30" },
      { a: "2027-12-07", b: "2027-12-14", target: "2027-12-21" },
    ];
    for (const [i, r] of rounds.entries()) {
      const a = await book(productId, r.a, next(r.a));
      const b = await book(productId, r.b, next(r.b));
      const moveA = () => editOrderItems(a, { items: [{ productId, qty: 1 }], eventDate: r.target, pickupDate: next(r.target) });
      const moveB = () => editOrderItems(b, { items: [{ productId, qty: 1 }], eventDate: r.target, pickupDate: next(r.target) });
      const [ra, rb] = i % 2 ? (await Promise.all([moveB(), moveA()])).reverse() : await Promise.all([moveA(), moveB()]);
      expect([ra.ok, rb.ok].filter(Boolean), r.target).toHaveLength(1);
      const loser = ra.ok ? b : a;
      const lost = ra.ok ? rb : ra;
      expect(lost).toMatchObject({ ok: false, reason: "unavailable" });
      expect(await dates(loser)).toEqual({ eventDate: loser === a ? r.a : r.b, pickupDate: next(loser === a ? r.a : r.b) });
      expect((await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, loser))).map((l) => l.qty)).toEqual([1]);
      expect(await dates(ra.ok ? a : b)).toEqual({ eventDate: r.target, pickupDate: next(r.target) });
    }
  });

  it("two multi-day orders moved onto overlapping days at once: exactly one wins", async () => {
    const productId = await oneUnit("cr11 multi-day race");
    const a = await book(productId, "2028-01-04", "2028-01-07"); // out 4, 5, 6
    const b = await book(productId, "2028-01-11", "2028-01-14"); // out 11, 12, 13
    const [ra, rb] = await Promise.all([
      editOrderItems(a, { items: [{ productId, qty: 1 }], eventDate: "2028-01-18", pickupDate: "2028-01-21" }), // out 18, 19, 20
      editOrderItems(b, { items: [{ productId, qty: 1 }], eventDate: "2028-01-20", pickupDate: "2028-01-23" }), // out 20, 21, 22
    ]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    if (!ra.ok) expect(await dates(a)).toEqual({ eventDate: "2028-01-04", pickupDate: "2028-01-07" });
    if (!rb.ok) expect(await dates(b)).toEqual({ eventDate: "2028-01-11", pickupDate: "2028-01-14" });
  });
});

function next(d: string) {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
