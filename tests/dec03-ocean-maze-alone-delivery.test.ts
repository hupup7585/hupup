import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Dec 3, 2026 (Hark's batch, sent 11:53 PM ET):
 *  - Ocean balls alone price (9:25 PM): no jumping balloon on the booking = 200 $20, 500 $30, 700 $40; with a balloon
 *    the add-on prices 200 $10, 500 $15, 700 $20. Balloon removed: the alone price.
 *  - Maze alone (9:25 PM): "Inflatable maze only" $165 shares the one maze with 6201 / 6202; no extra packs with it.
 *  - P14 (9:27-9:29 PM): ocean balls only pay the jumping balloon delivery ($10 Kiryas Joel, $15 outside).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { editOrderItems, orderHasMaze, reserveItem } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";
import { flatDelivery } from "@/lib/delivery-flat";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const ids: Record<string, number> = {};
const lines = async (orderId: number) => db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
const subtotal = async (orderId: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0].subtotalCents;
const book = async (productId: number, eventDate: string, orderId: number | null = null) => {
  const r = await reserveItem({ orderId, productId, qty: 1, eventDate, channel: "STAFF" as never });
  if (!r.ok) throw new Error(`not booked: ${JSON.stringify(r)}`);
  return r.orderId;
};

beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  ids.balloon = (await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  const balls = await db.select().from(schema.products).where(eq(schema.products.sizeOrder, 1));
  for (const p of await db.select().from(schema.products)) {
    const m = /^(200|500|700) ocean balls$/.exec(p.name);
    if (m) ids[`o${m[1]}`] = p.id;
  }
  expect(balls.length).toBeGreaterThan(0);
  const [l] = await db.insert(schema.categories).values({ name: "Laser Tag", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  const lp = await db
    .insert(schema.products)
    .values([
      { categoryId: l.id, name: "Inflatable Maze with 6 Laser Guns", priceCents: 30000, quantity: 1, active: true },
      { categoryId: l.id, name: "Inflatable Maze with 4 Laser Guns", priceCents: 25000, quantity: 1, active: true },
      { categoryId: l.id, name: "Inflatable maze only", priceCents: 16500, quantity: 1, active: true },
      { categoryId: l.id, name: "6 Laser Guns", priceCents: 11000, quantity: 3, active: true },
    ])
    .returning();
  [ids.m6, ids.m4, ids.mazeOnly, ids.guns6] = lp.map((p) => p.id);
});

describe("ocean balls: the price when booked alone", () => {
  it("on by default with Abraham's prices; the Admin field is checked", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).oceanAlonePriceOn).toBe(true);
    const rule = configDefs().find((x) => x.key === "oceanAlonePrices")!.rule!;
    expect(rule("200 | 20\n500 | 30\n700 | 40")).toBeNull();
    expect(rule("200 twenty")).not.toBeNull();
  });
  it("balls alone: $20 / $30 / $40", async () => {
    for (const [k, cents, day] of [["o200", 2000, "2027-03-01"], ["o500", 3000, "2027-03-02"], ["o700", 4000, "2027-03-03"]] as const) {
      const o = await book(ids[k], day);
      expect((await lines(o))[0].unitPriceCents).toBe(cents);
      expect(await subtotal(o)).toBe(cents);
    }
  });
  it("balls with a jumping balloon: $10 / $15 / $20", async () => {
    for (const [k, cents, day] of [["o200", 1000, "2027-03-04"], ["o500", 1500, "2027-03-05"], ["o700", 2000, "2027-03-06"]] as const) {
      const o = await book(ids.balloon, day);
      await book(ids[k], day, o);
      expect((await lines(o)).find((x) => x.productId === ids[k])!.unitPriceCents).toBe(cents);
    }
  });
  it("the balloon removed, only balls left: the price switches to the alone price", async () => {
    const o = await book(ids.balloon, "2027-03-07");
    await book(ids.o500, "2027-03-07", o);
    expect(await subtotal(o)).toBe(10000 + 1500);
    const r = await editOrderItems(o, { items: [{ productId: ids.o500, qty: 1 }], eventDate: "2027-03-07", pickupDate: "2027-03-08" });
    expect(r.ok).toBe(true);
    expect((await lines(o))[0].unitPriceCents).toBe(3000);
    expect(await subtotal(o)).toBe(3000);
  });
  it("switch off: the add-on price always", async () => {
    await saveSetting("oceanAlonePriceOn" as never, false as never);
    const o = await book(ids.o200, "2027-03-09");
    expect((await lines(o))[0].unitPriceCents).toBe(1000);
    await saveSetting("oceanAlonePriceOn" as never, true as never);
  });
});

describe("maze alone", () => {
  it("booking the maze only: $165, the one maze is gone, so 6201 and 6202 show taken that day", async () => {
    const day = "2027-04-01";
    expect(await checkBookable(ids.m6, 1, day)).toBe(1);
    const o = await book(ids.mazeOnly, day);
    expect(await subtotal(o)).toBe(16500);
    expect(await checkBookable(ids.mazeOnly, 1, day)).toBe(0);
    expect(await checkBookable(ids.m6, 1, day)).toBe(0);
    expect(await checkBookable(ids.m4, 1, day)).toBe(0);
    expect(await checkBookable(ids.guns6, 3, day)).toBeGreaterThan(0); // guns alone are still free
  });
  it("the extra laser packs stay only with a maze with guns (maze only does not count; off: it does)", async () => {
    const a = await book(ids.mazeOnly, "2027-04-12");
    const b = await book(ids.m6, "2027-04-20");
    expect(await orderHasMaze(db, a)).toBe(false);
    expect(await orderHasMaze(db, b)).toBe(true);
    await saveSetting("mazeOnlyNoPacks" as never, false as never);
    expect(await orderHasMaze(db, a)).toBe(true);
    await saveSetting("mazeOnlyNoPacks" as never, true as never);
  });
});

describe("P14: ocean balls only pay the jumping balloon delivery", () => {
  const counts = (o: Partial<Record<"bounce" | "laser" | "paddle" | "ocean", number>>) => ({ bounce: 0, laser: 0, paddle: 0, ocean: 0, ...o });
  it("balls only: $10 in Kiryas Joel, $15 outside", () => {
    expect(flatDelivery(counts({ ocean: 1 }), true, {}).cents).toBe(1000);
    expect(flatDelivery(counts({ ocean: 2 }), false, {}).cents).toBe(1500);
  });
  it("balls with a balloon: the balloon delivery only, nothing added", () => {
    expect(flatDelivery(counts({ bounce: 1, ocean: 1 }), true, {}).cents).toBe(1000);
    expect(flatDelivery(counts({ bounce: 1, ocean: 1 }), false, {}).cents).toBe(1500);
  });
  it("switch off: free, as before", () => {
    expect(flatDelivery(counts({ ocean: 1 }), true, { deliveryOceanAloneAsBalloon: false }).cents).toBe(0);
  });
});
