import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-20 (Dec 3, 2026): the delivery price of "Other" catalog items. "bounce" (today): the bounce house
 * price. "own": their own Kiryas Joel / outside price. "none": no delivery charge for them (like ocean balls).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bookingFlatDelivery, flatDelivery } from "@/lib/delivery-flat";
import { saveSetting } from "@/lib/settings";

let popcorn = 0;
let castle = 0;
beforeAll(async () => {
  const [o] = await db.insert(schema.categories).values({ name: "Popcorn Machines", sortOrder: 5, active: true }).returning();
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  popcorn = (await db.insert(schema.products).values({ categoryId: o.id, name: "Popcorn Machine", priceCents: 5000, quantity: 9, active: true }).returning())[0].id;
  castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
});
const fee = async (ids: number[], kj: boolean, s: Record<string, unknown> = {}) => (await bookingFlatDelivery(ids.map((productId) => ({ productId, qty: 1 })), kj ? "local" : "area", s, "2027-07-19")).cents;

describe("PA-20: Other catalog items' delivery price", () => {
  it("bounce (today): at the bounce house price", async () => {
    expect(await fee([popcorn], true)).toBe(1000);
    expect(await fee([popcorn], false)).toBe(1500);
  });
  it("own: their own price; with a bounce house the bounce price is the flat charge", async () => {
    await saveSetting("deliveryOtherPrice" as never, "own" as never);
    expect(await fee([popcorn], true, { deliveryOtherKjCents: "700", deliveryOtherOutCents: "900" })).toBe(700);
    expect(await fee([popcorn], false, { deliveryOtherKjCents: "700", deliveryOtherOutCents: "900" })).toBe(900);
    expect(await fee([popcorn, castle], true, { deliveryOtherKjCents: "700" })).toBe(1000);
    // with the extra item amount on, the Other item counts as an extra item
    expect(await fee([popcorn, castle], true, { deliveryExtraItemOn: true })).toBe(1500);
  });
  it("none: no delivery charge for them", async () => {
    await saveSetting("deliveryOtherPrice" as never, "none" as never);
    expect(await fee([popcorn], true)).toBe(0);
    expect(await fee([popcorn, castle], true, { deliveryExtraItemOn: true })).toBe(1000);
    await saveSetting("deliveryOtherPrice" as never, "bounce" as never);
    expect(await fee([popcorn], true)).toBe(1000);
  });
  it("counts without an Other number still work (as before)", () => {
    expect(flatDelivery({ bounce: 1, laser: 0, paddle: 0, ocean: 0 }, true, {}).cents).toBe(1000);
  });
});
