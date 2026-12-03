import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-12 (Dec 3, 2026): the first paddle boats' price. "today" to start (the Admin price, else the boat's
 * catalog price); "fixed60" always $60. A switch (off to start) warns on the Offers page when the catalog price is not
 * the price charged.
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

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { quoteBooking } from "@/lib/order-pricing";
import { saveSetting } from "@/lib/settings";
import { paddlePriceWarning } from "@/lib/pa-options";

let boat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", sortOrder: 3, active: true }).returning();
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 5000, quantity: 20, active: true }).returning())[0].id;
});
const items = async () => (await quoteBooking({ items: [{ productId: boat, qty: 2 }], eventDate: "2027-07-19", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" })).itemsCents;

describe("PA-12: paddle boat first price", () => {
  it("today: the catalog price when the Admin price is empty", async () => {
    expect(await items()).toBe(10000);
  });
  it("fixed60: $60 each whatever the catalog says", async () => {
    await saveSetting("paddleBoatPriceMode" as never, "fixed60" as never);
    expect(await items()).toBe(12000);
    await saveSetting("paddleBoatPriceMode" as never, "today" as never);
    expect(await items()).toBe(10000);
  });
  it("the warning is off to start; on, it names the boats whose catalog price differs", () => {
    const boats = [{ name: "Paddle Boat", priceCents: 5000 }];
    expect(paddlePriceWarning(boats, { paddleBoatPriceCents: "6000" })).toBeNull();
    expect(paddlePriceWarning(boats, { paddleBoatPriceCents: "6000", paddlePriceMismatchWarn: true })).toBe("Paddle boats are charged $60.00 each, but the catalog says Paddle Boat $50.00.");
    expect(paddlePriceWarning(boats, { paddleBoatPriceCents: "", paddlePriceMismatchWarn: true })).toBeNull(); // the catalog price is charged
    expect(paddlePriceWarning(boats, { paddleBoatPriceMode: "fixed60", paddlePriceMismatchWarn: true })).toMatch(/\$60\.00/);
    expect(readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8")).toContain("data-paddle-price-warning");
  });
});
