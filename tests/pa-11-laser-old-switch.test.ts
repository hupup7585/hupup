import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-11 (Dec 3, 2026): the older "laser third set half price" switch against the newer every Nth pack
 * numbers. Owner selector, "today" to start: the switch turns the pack price on or off and the numbers decide which
 * pack and how much. "ruleOnly": the numbers apply whatever the switch says. "oldFixed": the switch uses every 3rd
 * pack at half price, whatever the numbers say.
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

let maze = 0;
let pack = 0;
beforeAll(async () => {
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 1, active: true }).returning();
  const [addons] = await db.insert(schema.categories).values({ name: "Laser tag add-ons", sortOrder: 2, active: true }).returning();
  maze = (await db.insert(schema.products).values({ categoryId: laser.id, name: "Inflatable Laser Maze", priceCents: 30000, quantity: 9, active: true }).returning())[0].id;
  pack = (await db.insert(schema.products).values({ categoryId: addons.id, name: "6-pack Laser Guns", priceCents: 7500, quantity: 9, active: true }).returning())[0].id;
});
const items = async () => (await quoteBooking({ items: [{ productId: maze, qty: 1 }, { productId: pack, qty: 2 }], eventDate: "2027-07-19", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" })).itemsCents;

describe("PA-11: the old third pack switch and the every Nth pack numbers", () => {
  it("today: the switch on, the numbers decide (3rd pack 50% off); the switch off, no pack price", async () => {
    expect(await items()).toBe(41250);
    await saveSetting("laserThirdSetHalfOn" as never, false as never);
    expect(await items()).toBe(45000);
  });
  it("ruleOnly: the numbers apply even with the switch off", async () => {
    await saveSetting("laserPackOldSwitch" as never, "ruleOnly" as never);
    expect(await items()).toBe(41250);
    await saveSetting("laserThirdSetHalfOn" as never, true as never);
  });
  it("oldFixed: every 3rd at half price whatever the numbers say; today the numbers win", async () => {
    await saveSetting("laserPackEvery" as never, "2" as never);
    await saveSetting("laserPackPercent" as never, "20" as never);
    await saveSetting("laserPackOldSwitch" as never, "today" as never);
    expect(await items()).toBe(43500); // the 2nd set (first add-on) 20% off: $60
    await saveSetting("laserPackOldSwitch" as never, "oldFixed" as never);
    expect(await items()).toBe(41250);
    await saveSetting("laserPackOldSwitch" as never, "today" as never);
  });
});
