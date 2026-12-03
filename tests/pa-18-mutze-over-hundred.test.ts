import { describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-18 (Dec 3, 2026): a Mutze Shabbos price over 100 percent. "rentals" (today): only the rental items
 * cost more. "everyItem": every item on the booking (ocean balls and extras too). At 100 percent or less nothing changes.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db } from "@/lib/db";
import { offerChoice } from "@/lib/offers";

const SAT = "2027-07-17"; // a regular Shabbos
const o = { id: 1, customerId: null, eventDate: SAT, pickupDate: "2027-07-18", spanDays: 0, offerNote: null };
const ls = [
  { id: 1, productId: 1, qty: 1, unitPriceCents: 20000, category: "Jumping Balloons", kind: "jumping_balloon" as const },
  { id: 2, productId: 2, qty: 1, unitPriceCents: 2000, category: "Ocean Balls", kind: "ocean_balls" as const },
];
const run = (s: Record<string, unknown>) => offerChoice(db as never, o, ls, s as never, async () => null);

describe("PA-18: Mutze Shabbos price over 100 percent", () => {
  it("today (rentals): 150 percent adds half the rental only", async () => {
    expect((await run({ mutzePriceRegular: "percent:150" })).discountCents).toBe(-10000);
    expect((await run({ mutzePriceRegular: "percent:150", mutzeOverHundredScope: "rentals" })).discountCents).toBe(-10000);
  });
  it("everyItem: the ocean balls cost more too", async () => {
    expect((await run({ mutzePriceRegular: "percent:150", mutzeOverHundredScope: "everyItem" })).discountCents).toBe(-11000);
  });
  it("at or under 100 percent the choice changes nothing", async () => {
    expect((await run({ mutzePriceRegular: "percent:75", mutzeOverHundredScope: "everyItem" })).discountCents).toBe(5000);
    expect((await run({ mutzePriceRegular: "percent:100", mutzeOverHundredScope: "everyItem" })).discountCents).toBe(0);
  });
});
