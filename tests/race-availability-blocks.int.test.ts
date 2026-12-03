import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";

/**
 * New plan Main, WF-18 + WF-25: against a real Postgres (DATABASE_URL), a new dated block and bookings racing for the
 * last unit: the block and a booking never both take it. Skipped without a database. Nothing is deleted: the test's
 * blocks are ended, its orders cancelled and its item switched off, and the switch is put back.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("a block and bookings racing for the last unit (Postgres)", async () => {
  const { db, schema, closeDb } = await import("@/lib/db");
  const { reserveItem, createOrderWithItems } = await import("@/lib/orders");
  const { addBlock, endBlock } = await import("@/lib/availability-blocks");
  const { checkBookable } = await import("@/lib/availability");
  const orders: number[] = [];
  const blocks: number[] = [];
  const products: number[] = [];
  const was = (await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "availabilityBlocksOn")))[0];
  const setOn = (v: unknown) =>
    db.insert(schema.appSettings).values({ key: "availabilityBlocksOn", value: v as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v as never } });
  await setOn(true);

  afterAll(async () => {
    for (const id of blocks) await endBlock(id, { userId: null }, "race test").catch(() => undefined);
    if (orders.length) await db.update(schema.orders).set({ status: "CANCELLED" }).where(inArray(schema.orders.id, orders));
    if (products.length) await db.update(schema.products).set({ active: false }).where(inArray(schema.products.id, products));
    await setOn(was ? was.value : false);
    await closeDb();
  });

  it("a block and three bookings at once for one unit: exactly one wins", async () => {
    const [cat] = await db.select().from(schema.categories).limit(1);
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Race block test ${Date.now()}`, priceCents: 1000, quantity: 1, active: true }).returning();
    products.push(p.id);
    const date = "2027-05-12";
    const hold = new Date(Date.now() + 60_000);
    const results = await Promise.all([
      reserveItem({ productId: p.id, qty: 1, eventDate: date, pickupDate: "2027-05-13", channel: "PHONE", holdExpiresAt: hold }).then((r) => ({ kind: "booking", ok: r.ok, id: r.ok ? r.orderId : 0 })),
      addBlock({ productId: p.id, qty: 1, startDate: date, endDate: date, reason: "torn seam" }, { userId: null }).then(
        (b) => ({ kind: "block", ok: true, id: b.id }),
        () => ({ kind: "block", ok: false, id: 0 }),
      ),
      createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: date, pickupDate: "2027-05-13", channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold, paidCents: 0 }).then((r) => ({ kind: "booking", ok: r.ok, id: r.ok ? r.orderId : 0 })),
      reserveItem({ productId: p.id, qty: 1, eventDate: date, pickupDate: "2027-05-13", channel: "PHONE", holdExpiresAt: hold }).then((r) => ({ kind: "booking", ok: r.ok, id: r.ok ? r.orderId : 0 })),
    ]);
    for (const r of results) if (r.ok) (r.kind === "block" ? blocks : orders).push(r.id);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await checkBookable(p.id, 1, date, db, "2027-05-13")).toBe(0);
  });
});
