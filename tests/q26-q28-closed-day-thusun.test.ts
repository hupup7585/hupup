import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Q26 (Hark for Abraham, Dec 2, 2026, 12:07 AM ET): an item kept over a closed day (box 17, e.g. Friday through Shabbos,
 * picked up after) is 1.5 x its own day price ($247.50 for a $165 item), EVERY item: ocean balls and laser tag too, no
 * exceptions; web, staff and phone price through offers.ts; the 1.5 stays editable in Admin.
 * Q28 (12:08 AM): when the Owner later turns OFF the Thursday-to-Sunday 1.5x option, bookings already made keep their price.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bestOffer, bestOfferFor, OFFER_NOTES } from "@/lib/offers";
import { closedDayOffer, closedDayTimes } from "@/lib/holiday-rentals";
import { secondDayItemLines } from "@/lib/second-day";

const P: Record<string, number> = {};
const line = (id: number, unit: number, category: string, qty = 1) => ({ id, productId: id, qty, unitPriceCents: unit, category, name: category });

beforeAll(async () => {
  const cats: Record<string, number> = {};
  for (const name of ["Jumping Balloons", "Ocean Balls", "Laser Tag", "Party Extras"]) cats[name] = (await db.insert(schema.categories).values({ name, sortOrder: 1, active: true }).returning())[0].id;
  for (const [cat, name, price] of [["Jumping Balloons", "Wheel Thrill", 16500], ["Ocean Balls", "500 Ocean Balls", 2000], ["Laser Tag", "6 Laser Guns", 11000], ["Party Extras", "Table", 1500]] as const)
    P[name] = (await db.insert(schema.products).values({ categoryId: cats[cat], name, priceCents: price, quantity: 5, active: true }).returning())[0].id;
});

async function order(o: { eventDate: string; pickupDate: string; spanDays?: number | null; offerNote?: string | null }, items: [string, number, number][]) {
  const [r] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", subtotalCents: 0, ...o } as never).returning();
  for (const [name, qty, price] of items) await db.insert(schema.orderItems).values({ orderId: r.id, productId: P[name], qty, unitPriceCents: price });
  return r.id;
}

describe("Q26: closed-day price = 1.5 x each item's own day price, every item", () => {
  it("$165 item over a closed day = $247.50", async () => {
    const id = await order({ eventDate: "2027-03-05", pickupDate: "2027-03-07", spanDays: 1.5 }, [["Wheel Thrill", 1, 16500]]);
    const r = await bestOffer(db, id, {} as never);
    expect(16500 - r.discountCents).toBe(24750);
  });

  it("ocean balls, laser tag and every other item are 1.5 x too (no exceptions)", async () => {
    const ls = [line(1, 16500, "Jumping Balloons"), line(2, 2000, "Ocean Balls", 2), line(3, 11000, "Laser Tag"), line(4, 1500, "Party Extras", 3)];
    const r = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2027-03-05", pickupDate: "2027-03-07", spanDays: 1.5 }, ls, {} as never, async () => null);
    const items = 16500 + 4000 + 11000 + 4500;
    expect(items - r.discountCents).toBe(Math.round(items * 1.5));
    expect(r.note).toBe("Closed day: one and a half days");
  });

  it("the receipt's second-day lines list every item and add up to the charge exactly", () => {
    const items = [
      { qty: 1, name: "Wheel Thrill", unitPriceCents: 16500, categoryName: "Jumping Balloons" },
      { qty: 3, name: "Table", unitPriceCents: 1500, categoryName: "Party Extras" },
    ];
    const sd = secondDayItemLines(items, { offerNote: "Closed day: one and a half days", offerDiscountCents: -(8250 + 2250), eventDate: "2027-03-08" })!;
    expect(sd.lines.map((l) => l.cents)).toEqual([8250, 2250]);
  });

  it("the 1.5 is editable in Admin (closedDayPriceTimes); the phone says each item's price x that number", async () => {
    const { configDef } = await import("@/lib/config-registry");
    expect(configDef("closedDayPriceTimes")).toMatchObject({ mode: "edit", type: "number", min: 1, max: 3 });
    expect(closedDayTimes({})).toBe(1.5);
    expect(closedDayTimes({ closedDayPriceTimes: "1.75" })).toBe(1.75);
    expect(closedDayTimes({ closedDayPriceTimes: "9" })).toBe(1.5);
    // a plain weekday closed day (not Chanukah or Chol Hamoed), the days before and after open
    const isClosed = (iso: string) => iso === "2027-03-10";
    expect(closedDayOffer("2027-03-10", "2027-03-01", { closedDayPriceTimes: "1.75" } as never, isClosed)).toMatchObject({ days: 1.75, spanDays: 1.75 });
    expect(closedDayOffer("2027-03-10", "2027-03-01", {} as never, isClosed)).toMatchObject({ days: 1.5, spanDays: 1.5 });
    const flow = (await import("node:fs")).readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("price: spokenMoney(Math.round(prod.priceCents * offer.days))");
  });
});

describe("Q28: turning off Thursday to Sunday later keeps the price of bookings already made", () => {
  it("a booked Thursday to Sunday keeps 1.5x when the option is off; a new one follows the switch", async () => {
    const thu = "2027-01-21";
    const mon = "2027-01-25";
    const booked = await order({ eventDate: thu, pickupDate: mon, offerNote: OFFER_NOTES.thuSun }, [["Wheel Thrill", 1, 16500]]);
    expect(await bestOffer(db, booked, { offerThuSunOn: true })).toEqual({ discountCents: -8250, note: OFFER_NOTES.thuSun });
    // the Owner turns it off: the booking keeps its price
    expect(await bestOffer(db, booked, { offerThuSunOn: false })).toEqual({ discountCents: -8250, note: OFFER_NOTES.thuSun });
    // a new booking made while it is off is priced as the switch says (no Thursday to Sunday price)
    const fresh = await order({ eventDate: thu, pickupDate: mon }, [["Wheel Thrill", 1, 16500]]);
    expect((await bestOffer(db, fresh, { offerThuSunOn: false })).note).not.toBe(OFFER_NOTES.thuSun);
    expect(await bestOffer(db, fresh, { offerThuSunOn: true })).toEqual({ discountCents: -8250, note: OFFER_NOTES.thuSun });
  });
});
