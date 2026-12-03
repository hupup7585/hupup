import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-19 (Dec 3, 2026): the free delivery promo on a delivery date in a Chanukah or Chol Hamoed week.
 * "allowed" (today): it runs those weeks too. "followNoPromos": stopped while the "no promos" switch is on.
 * "blocked": never those weeks.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bookingFlatDelivery } from "@/lib/delivery-flat";
import { holidayWeek } from "@/lib/holiday-rentals";

let castle = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
});
const CHANUKAH = "2026-12-07";
const PLAIN = "2027-07-19";
const PROMO = { deliveryPromoOn: true, deliveryPromoKjCents: "0" };
const fee = async (date: string, s: Record<string, unknown>) => (await bookingFlatDelivery([{ productId: castle, qty: 1 }], "local", s, date)).cents;

describe("PA-19: free delivery promo in Chanukah and Chol Hamoed weeks", () => {
  it("the test date is in Chanukah", () => expect(holidayWeek(CHANUKAH)).toBe("chanukah"));
  it("allowed (today): free in Chanukah too", async () => {
    expect(await fee(CHANUKAH, { ...PROMO, holidayNoPromos: true })).toBe(0);
    expect(await fee(CHANUKAH, { ...PROMO, holidayNoPromos: true, holidayDeliveryPromo: "allowed" })).toBe(0);
  });
  it("followNoPromos: stopped while the no promos switch is on", async () => {
    expect(await fee(CHANUKAH, { ...PROMO, holidayNoPromos: true, holidayDeliveryPromo: "followNoPromos" })).toBe(1000);
    expect(await fee(CHANUKAH, { ...PROMO, holidayNoPromos: false, holidayDeliveryPromo: "followNoPromos" })).toBe(0);
  });
  it("blocked: never in those weeks; other weeks unchanged", async () => {
    expect(await fee(CHANUKAH, { ...PROMO, holidayNoPromos: false, holidayDeliveryPromo: "blocked" })).toBe(1000);
    expect(await fee(PLAIN, { ...PROMO, holidayDeliveryPromo: "blocked" })).toBe(0);
  });
});
