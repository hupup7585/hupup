import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-21 (Dec 3, 2026): laser packs and the "$5 for each extra item" delivery amount (itself off to
 * start). "each" (today): every laser set and pack counts as an item. "laserAsOne": all the laser tag on a booking is
 * one item. A switch (off to start): the free delivery promo waives the extra item amount.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bookingFlatDelivery, flatDelivery } from "@/lib/delivery-flat";

const n = (c: Partial<Record<"bounce" | "laser" | "paddle" | "ocean", number>>) => ({ bounce: 0, laser: 0, paddle: 0, ocean: 0, ...c });
const ON = { deliveryExtraItemOn: true };
let castle = 0;
let slide = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
});

describe("PA-21: laser packs and the extra item amount", () => {
  it("each (today): a maze and 2 packs = $15 + 2 x $5", () => {
    expect(flatDelivery(n({ laser: 3 }), true, ON).cents).toBe(2500);
    expect(flatDelivery(n({ laser: 3 }), true, { ...ON, deliveryLaserPackExtra: "each" }).cents).toBe(2500);
    expect(flatDelivery(n({ laser: 3 }), true, {}).cents).toBe(1500); // the amount itself is off to start
  });
  it("laserAsOne: all the laser tag is one item", () => {
    expect(flatDelivery(n({ laser: 3 }), true, { ...ON, deliveryLaserPackExtra: "laserAsOne" }).cents).toBe(1500);
    expect(flatDelivery(n({ laser: 3, bounce: 1 }), true, { ...ON, deliveryLaserPackExtra: "laserAsOne" }).cents).toBe(2000);
  });
  it("the promo waives the extra item amount only with the switch on", async () => {
    const lines = [{ productId: castle, qty: 1 }, { productId: slide, qty: 1 }];
    const promo = { ...ON, deliveryPromoOn: true, deliveryPromoKjCents: "500" }; // a promo price that is not $0
    expect((await bookingFlatDelivery(lines, "local", promo, "2027-07-19")).cents).toBe(1500);
    expect((await bookingFlatDelivery(lines, "local", { ...promo, deliveryPromoWaivesExtraItem: true }, "2027-07-19")).cents).toBe(1000);
    expect((await bookingFlatDelivery(lines, "local", { ...ON, deliveryPromoWaivesExtraItem: true }, "2027-07-19")).cents).toBe(1500); // no promo running
  });
});
