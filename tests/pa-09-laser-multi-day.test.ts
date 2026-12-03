import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-09 (Dec 3, 2026): the laser every Nth pack price on a booking charged for more than one day. An
 * Owner selector, "kept" (today) to start: every day keeps the pack price. "lost", "perDay" and "oneDayValue" change
 * only such bookings. A Thursday to Sunday booking (1.5 times) with a maze and two add-on packs: the 3rd set is $37.50
 * instead of $75 (saving $37.50).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }),
}));

import { db, schema } from "@/lib/db";
import { quoteBooking } from "@/lib/order-pricing";
import { saveSetting } from "@/lib/settings";
import { laserMultiDayDelta } from "@/lib/pa-options";

let maze = 0;
let pack = 0;
beforeAll(async () => {
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 1, active: true }).returning();
  const [addons] = await db.insert(schema.categories).values({ name: "Laser tag add-ons", sortOrder: 2, active: true }).returning();
  maze = (await db.insert(schema.products).values({ categoryId: laser.id, name: "Inflatable Laser Maze", priceCents: 30000, quantity: 9, active: true }).returning())[0].id;
  pack = (await db.insert(schema.products).values({ categoryId: addons.id, name: "6-pack Laser Guns", priceCents: 7500, quantity: 9, active: true }).returning())[0].id;
  await saveSetting("offerThuSunOn" as never, true as never);
});

const quote = (thuSun: boolean) => quoteBooking({ items: [{ productId: maze, qty: 1 }, { productId: pack, qty: 2 }], eventDate: "2027-07-15", thuSun, phone: null, address: "1 Main St, Monroe, NY 10950" });

describe("PA-09: laser pack price on a booking of several days", () => {
  it("the numbers: kept 0, lost all days, per day a full saving each day, one day value once", () => {
    expect(laserMultiDayDelta("kept", 3750, 1.5)).toBe(0);
    expect(laserMultiDayDelta("lost", 3750, 1.5)).toBe(-5625);
    expect(laserMultiDayDelta("perDay", 3750, 1.5)).toBe(1875);
    expect(laserMultiDayDelta("perDay", 3750, 2)).toBe(0);
    expect(laserMultiDayDelta("oneDayValue", 3750, 2)).toBe(-3750);
    expect(laserMultiDayDelta("lost", 3750, 1)).toBe(0); // one day: never changed
  });

  it("default kept = today: the second half day keeps the pack price", async () => {
    const q = await quote(true);
    expect(q.itemsCents).toBe(41250); // 300 + 75 + 37.50
    expect(q.offerCents).toBe(-20625); // half of 412.50
  });

  it("each option changes only the booking of several days", async () => {
    const one = await quote(false);
    for (const [mode, offer] of [["lost", -26250], ["oneDayValue", -22500], ["perDay", -18750]] as const) {
      await saveSetting("laserPackMultiDay" as never, mode as never);
      expect((await quote(true)).offerCents, mode).toBe(offer);
      expect((await quote(false)).offerCents, `${mode} one day`).toBe(one.offerCents);
    }
    await saveSetting("laserPackMultiDay" as never, "kept" as never);
    expect((await quote(true)).offerCents).toBe(-20625);
  });
});
