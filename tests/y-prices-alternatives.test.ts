import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments decisions Y1-Y20 (section A, prices and offers, Dec 3, 2026) and Books B4: each alternative Abraham listed is
 * an Owner option that starts at today's behavior. For each: the start value, today's behavior with it, and the
 * alternative working.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 2500, kind: "area" }),
}));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { quoteBooking, ensurePriced } from "@/lib/order-pricing";
import { totalsWithFee } from "@/lib/pricing";
import * as Y from "@/lib/y-options";
import { closedDayExtra, extraDays, thuSunAdjustment, bestOfferChoice, offerSwitches, OFFER_NOTES } from "@/lib/offers";
import { friMutzeOffered } from "@/lib/holiday-rentals";
import { areaAt, areaAtHigher, type DeliveryArea } from "@/lib/delivery-areas";
import { deliveryOverrideFor, setDeliveryOverride } from "@/lib/delivery-override";
import { thuSunRepriceApply, thuSunRepricePreview } from "@/lib/thu-sun-reprice";
import { recalcSubtotal } from "@/lib/orders";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
let bounce = 0;
let paddle = 0;
let mazeCheap = 0;
let mazeDear = 0;
const ADDR = "1 Main St, Monroe, NY 10950";
const quote = (items: { productId: number; qty: number }[], extra: { phone?: string; eventDate?: string } = {}) =>
  quoteBooking({ items, eventDate: extra.eventDate ?? "2027-07-19", thuSun: false, phone: extra.phone ?? null, address: ADDR });

beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.categories).values({ name: "Paddle Boats", sortOrder: 2, active: true }).returning();
  const [l] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 3, active: true }).returning();
  bounce = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
  paddle = (await db.insert(schema.products).values({ categoryId: p.id, name: "Paddle Boat", priceCents: 5000, quantity: 20, active: true }).returning())[0].id;
  mazeCheap = (await db.insert(schema.products).values({ categoryId: l.id, name: "Small Laser Maze", priceCents: 20000, quantity: 9, active: true }).returning())[0].id;
  mazeDear = (await db.insert(schema.products).values({ categoryId: l.id, name: "Big Laser Maze", priceCents: 30000, quantity: 9, active: true }).returning())[0].id;
});

describe("every new option starts at today's value", () => {
  it("defaults", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect({
      deliveryPriceBase: d.deliveryPriceBase, deliveryChargeDays: d.deliveryChargeDays, deliveryFreeOverCents: d.deliveryFreeOverCents, deliveryCustomerCents: d.deliveryCustomerCents,
      deliveryOwnerOverrideOn: d.deliveryOwnerOverrideOn, zoneLinePrice: d.zoneLinePrice, fourthSundayDeliveryTimes: d.fourthSundayDeliveryTimes, fourthSundayFreeDelivery: d.fourthSundayFreeDelivery,
      fourthSundayReward: d.fourthSundayReward, fourthSundayFrom: d.fourthSundayFrom, fourthSundayTo: d.fourthSundayTo, secretaryDiscountMaxPercent: d.secretaryDiscountMaxPercent, promoCodesOn: d.promoCodesOn,
      dollarDiscountDays: d.dollarDiscountDays, laserPackCount: d.laserPackCount, laserPackHolidayOff: d.laserPackHolidayOff, paddleTierTable: d.paddleTierTable, oceanSecondDay: d.oceanSecondDay,
      twoDayAddons: d.twoDayAddons, shabbosTimesByCategory: d.shabbosTimesByCategory, friMutzeDates: d.friMutzeDates, closedDayTimesByType: d.closedDayTimesByType, thuSunRepriceOn: d.thuSunRepriceOn,
      setupPriceByCategory: d.setupPriceByCategory, setupTempCents: d.setupTempCents, setupTempUntil: d.setupTempUntil, salesTaxNewPercent: d.salesTaxNewPercent, salesTaxNewFrom: d.salesTaxNewFrom,
      deliveryTaxFree: d.deliveryTaxFree, untaxedItems: d.untaxedItems,
    }).toEqual({
      deliveryPriceBase: "flat", deliveryChargeDays: "perOrder", deliveryFreeOverCents: "0", deliveryCustomerCents: "", deliveryOwnerOverrideOn: false, zoneLinePrice: "lower", fourthSundayDeliveryTimes: "1",
      fourthSundayFreeDelivery: false, fourthSundayReward: "free", fourthSundayFrom: "", fourthSundayTo: "", secretaryDiscountMaxPercent: "0", promoCodesOn: false, dollarDiscountDays: "perDay",
      laserPackCount: "perGroup", laserPackHolidayOff: false, paddleTierTable: "", oceanSecondDay: "halfOff", twoDayAddons: "fullDays", shabbosTimesByCategory: "", friMutzeDates: "",
      closedDayTimesByType: "", thuSunRepriceOn: false, setupPriceByCategory: "", setupTempCents: "", setupTempUntil: "", salesTaxNewPercent: "", salesTaxNewFrom: "", deliveryTaxFree: false, untaxedItems: "",
    });
    // each choice's first option is today's
    for (const [k, v] of Object.entries(Y.Y_CHOICES)) expect(d[k], k).toBe(v[0]);
  });
});

describe("Y1 / Y3 / Y4 delivery and Y20 / B4 tax on a live total", () => {
  it("today: the flat bounce house price outside Kiryas Joel, taxed with the rentals at 8.125 percent", async () => {
    const q = await quote([{ productId: bounce, qty: 1 }], { phone: "+18455551234" });
    expect([q.itemsCents, q.deliveryCents, q.taxCents, q.totalCents]).toEqual([20000, 1500, 1747, 23247]);
  });
  it("Y1 map: the zone price; back to flat", async () => {
    await set("deliveryPriceBase", "map");
    expect((await quote([{ productId: bounce, qty: 1 }])).deliveryCents).toBe(2500);
    await set("deliveryPriceBase", "flat");
    expect((await quote([{ productId: bounce, qty: 1 }])).deliveryCents).toBe(1500);
  });
  it("Y1 free delivery from an amount, and a customer's own price", async () => {
    await set("deliveryFreeOverCents", "15000");
    expect((await quote([{ productId: bounce, qty: 1 }])).deliveryCents).toBe(0);
    await set("deliveryFreeOverCents", "25000");
    expect((await quote([{ productId: bounce, qty: 1 }])).deliveryCents).toBe(1500);
    await set("deliveryFreeOverCents", "0");
    await set("deliveryCustomerCents", "845-555-1234 = 500");
    expect((await quote([{ productId: bounce, qty: 1 }], { phone: "+18455551234" })).deliveryCents).toBe(500);
    expect((await quote([{ productId: bounce, qty: 1 }], { phone: "+18455550000" })).deliveryCents).toBe(1500);
    await set("deliveryCustomerCents", "");
  });
  it("Y3 / Y4 helpers: 4th Sunday delivery times, free delivery, percent, dates", () => {
    const s = { ...(SETTING_DEFAULTS as Record<string, unknown>) };
    expect(Y.adjustDelivery(1500, { rentalsCents: 1, fourthSunday: true }, s)).toBe(1500);
    expect(Y.adjustDelivery(1500, { rentalsCents: 1, fourthSunday: true }, { ...s, fourthSundayDeliveryTimes: "2" })).toBe(3000);
    expect(Y.adjustDelivery(1500, { rentalsCents: 1, fourthSunday: true }, { ...s, fourthSundayFreeDelivery: true })).toBe(0);
    expect(Y.adjustDelivery(1500, { rentalsCents: 1, fourthSunday: false }, { ...s, fourthSundayFreeDelivery: true })).toBe(1500);
    expect(Y.fourthSundayCents(16500, 30000, s)).toBe(16500);
    expect(Y.fourthSundayCents(16500, 30000, { ...s, fourthSundayReward: "percent", fourthSundayPercent: "20" })).toBe(6000);
    expect(Y.fourthSundayInRange("2027-07-18", s)).toBe(true);
    expect(Y.fourthSundayInRange("2027-07-18", { ...s, fourthSundayFrom: "2027-08-01" })).toBe(false);
    expect(Y.fourthSundayInRange("2027-07-18", { ...s, fourthSundayTo: "2027-07-01" })).toBe(false);
  });
  it("Y20: a new rate from its date; no tax on delivery with the switch", async () => {
    await set("salesTaxNewPercent", "10");
    await set("salesTaxNewFrom", "2028-01-01");
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(1747);
    await set("salesTaxNewFrom", "2027-01-01");
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(2150);
    await set("salesTaxNewPercent", "");
    await set("salesTaxNewFrom", "");
    await set("deliveryTaxFree", true);
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(1625);
    await set("deliveryTaxFree", false);
    expect(totalsWithFee(20000, "Monroe", 1500, { salesTaxPercent: "8.125" } as never).taxCents).toBe(1747);
  });
  it("Books B4: an untaxed catalog item, by number or exact name", async () => {
    await set("untaxedItems", String(bounce));
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(122); // the delivery only
    await set("untaxedItems", "castle");
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(122);
    await set("untaxedItems", "Some Other Item");
    expect((await quote([{ productId: bounce, qty: 1 }])).taxCents).toBe(1747);
    await set("untaxedItems", "");
    expect(Y.untaxedCents([{ productId: 1, name: "X", qty: 2, unitPriceCents: 500 }], { untaxedItems: "1" }, 600)).toBe(600);
  });
});

describe("Y2: a house on a zone line, and the Owner's delivery price by hand", () => {
  const sq = (x0: number): [number, number][] => [[x0, 0], [x0 + 1, 0], [x0 + 1, 1], [x0, 1], [x0, 0]];
  const areas: DeliveryArea[] = [
    { id: "a", mapName: "Local", name: "Kiryas Joel", priceCents: null, polygons: [sq(0)] },
    { id: "b", mapName: "Monroe", name: "Monroe", priceCents: null, polygons: [sq(0.5)] },
  ];
  it("lower (today): the Kiryas Joel zone wins; higher: the outside zone", () => {
    expect(areaAt(0.75, 0.5, areas)?.id).toBe("a");
    expect(areaAtHigher(0.75, 0.5, areas)?.id).toBe("b");
    expect(areaAtHigher(0.2, 0.5, areas)?.id).toBe("a"); // only in one zone: that zone
  });
  it("delivery by hand: off = never; on = Owner only, with a reason, logged, the order priced again", async () => {
    const [o] = await db.insert(schema.orders).values({ channel: "POS", eventDate: "2027-07-19", pickupDate: "2027-07-20", status: "PENDING_PAYMENT", deliveryAddress: ADDR }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: bounce, qty: 1, unitPriceCents: 20000 });
    expect(await ensurePriced(o.id)).toBe(true);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].deliveryFeeCents).toBe(1500);
    await expect(setDeliveryOverride(o.id, 0, "family friend", { userId: null, name: "Owner", role: "owner" })).rejects.toThrow(/turned off/);
    await set("deliveryOwnerOverrideOn", true);
    await expect(setDeliveryOverride(o.id, 0, "family friend", { userId: 5, name: "Sec", role: "secretary" })).rejects.toThrow(/Only the Owner/);
    await expect(setDeliveryOverride(o.id, 0, "no", { userId: null, name: "Owner", role: "owner" })).rejects.toThrow(/reason/);
    await setDeliveryOverride(o.id, 0, "family friend", { userId: null, name: "Owner", role: "owner" });
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect(after.deliveryFeeCents).toBe(0);
    expect(after.taxCents).toBe(1625);
    expect(await deliveryOverrideFor(o.id)).toBe(0);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.delivery_override_set"));
    expect(log.length).toBe(1);
    await setDeliveryOverride(o.id, null, "", { userId: null, name: "Owner", role: "owner" });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].deliveryFeeCents).toBe(1500);
    await set("deliveryOwnerOverrideOn", false);
  });
});

describe("Y6: a Secretary's limit and coupon codes", () => {
  it("0 (today) = Owner only; a limit allows percent up to it", () => {
    expect(Y.secretaryDiscountProblem({ kind: "percent", percent: 5 }, { secretaryDiscountMaxPercent: "0" })).toMatch(/Only the Owner/);
    expect(Y.secretaryDiscountProblem({ kind: "percent", percent: 5 }, { secretaryDiscountMaxPercent: "10" })).toBeNull();
    expect(Y.secretaryDiscountProblem({ kind: "percent", percent: 15 }, { secretaryDiscountMaxPercent: "10" })).toMatch(/up to 10/);
    expect(Y.secretaryDiscountProblem({ kind: "amount", percent: null }, { secretaryDiscountMaxPercent: "10" })).toMatch(/percent/);
  });
  it("coupon codes never count while off (today); on, the saved code matches", () => {
    const rules = [{ id: "r1", on: true, who: "coupon", code: "SUMMER-10" }];
    expect(Y.promoCodeMatch("summer-10", rules, {})).toBeNull();
    expect(Y.promoCodeMatch("summer-10", rules, { promoCodesOn: true })).toBe("r1");
    expect(Y.promoCodeMatch("WINTER", rules, { promoCodesOn: true })).toBeNull();
  });
});

describe("Y7: a dollar customer discount on a booking of several days", () => {
  it("perDay (today): every day; perBooking: the first day only", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455557777" }).returning();
    await db.insert(schema.customerDiscounts).values({ phone: "+18455557777", kind: "amount", amountCents: 2500, note: "" });
    const day = async (d: string) => {
      const [o] = await db.insert(schema.orders).values({ channel: "POS", customerId: c.id, eventDate: d, pickupDate: d, status: "PENDING_PAYMENT" }).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: bounce, qty: 1, unitPriceCents: 20000 });
      return o.id;
    };
    const a = await day("2027-07-20");
    const b = await day("2027-07-21");
    await db.update(schema.orders).set({ paymentGroupId: a }).where(sql`${schema.orders.id} IN (${a}, ${b})`);
    const off = async (id: number) => (await bestOfferChoice(db as never, id, await offerSwitches(db as never))).discountCents;
    expect([await off(a), await off(b)]).toEqual([2500, 2500]);
    await set("dollarDiscountDays", "perBooking");
    expect([await off(a), await off(b)]).toEqual([2500, 0]);
    await set("dollarDiscountDays", "perDay");
  });
});

describe("Y8 laser pack count, Y10 paddle boat table", () => {
  it("perGroup (today): the cheapest maze of three; wholeOrder: the third in the order added", async () => {
    const items = [{ productId: mazeCheap, qty: 1 }, { productId: mazeDear, qty: 2 }];
    expect((await quote(items)).itemsCents).toBe(70000); // 20000 halved + 30000 + 30000
    await set("laserPackCount", "wholeOrder");
    expect((await quote(items)).itemsCents).toBe(65000); // the 3rd maze (30000) halved
    await set("laserPackCount", "perGroup");
  });
  it("off on holidays: off (today) the pack price stays in Chanukah; on, full prices that week only", async () => {
    const items = [{ productId: mazeCheap, qty: 1 }, { productId: mazeDear, qty: 2 }];
    expect((await quote(items, { eventDate: "2027-12-27" })).itemsCents).toBe(70000);
    await set("laserPackHolidayOff", true);
    expect((await quote(items, { eventDate: "2027-12-27" })).itemsCents).toBe(80000);
    expect((await quote(items)).itemsCents).toBe(70000);
    await set("laserPackHolidayOff", false);
  });
  it("blank table (today): the catalog price; a table and a season", async () => {
    expect((await quote([{ productId: paddle, qty: 2 }])).itemsCents).toBe(10000);
    await set("paddleTierTable", "1-1 = 7000\n2+ = 4000");
    expect((await quote([{ productId: paddle, qty: 2 }])).itemsCents).toBe(11000);
    await set("paddleTierTable", "1+ = 9000\n1+ = 3000 from 2027-07-01 to 2027-07-31");
    expect((await quote([{ productId: paddle, qty: 2 }])).itemsCents).toBe(6000);
    expect((await quote([{ productId: paddle, qty: 2 }], { eventDate: "2027-08-02" })).itemsCents).toBe(18000);
    await set("paddleTierTable", "");
    expect(Y.paddleTiersProblem("1-2 = 6000\n3+ = 4500")).toBeNull();
    expect(Y.paddleTiersProblem("boats = 5")).toMatch(/Not understood/);
  });
});

describe("Y12 / Y13 / Y14 / Y17 second days, Y15 Friday plus Mutze Shabbos dates", () => {
  const ocean = { id: 1, productId: 1, qty: 1, unitPriceCents: 1000, category: "Ocean Balls" };
  const castle = { id: 2, productId: 2, qty: 1, unitPriceCents: 20000, category: "Bounce Houses" };
  const pack = { id: 3, productId: 3, qty: 1, unitPriceCents: 7500, category: "Laser tag add-ons" };
  it("Y12 halfOff (today); fullPrice; oneDay", () => {
    expect(thuSunAdjustment([castle, ocean])).toBe(-10500);
    expect(thuSunAdjustment([castle, ocean], true, 1.5, { oceanSecondDay: "fullPrice" })).toBe(-11000);
    expect(thuSunAdjustment([castle, ocean], true, 1.5, { oceanSecondDay: "oneDay" })).toBe(-10000);
    expect(extraDays([castle, ocean], 1.5)).toBe(10500);
    expect(extraDays([castle, ocean], 1.5, { oceanSecondDay: "oneDay" })).toBe(10000);
  });
  it("closed day: today every line at the span; Y13 add-ons one and a half; Y14 by category; Y17 by type", () => {
    const reg = { eventDate: "2027-07-16", holiday: false }; // a Friday
    expect(closedDayExtra([castle, ocean, pack], 1.5, reg, {})).toBe(extraDays([castle, ocean, pack], 1.5));
    expect(closedDayExtra([castle, ocean, pack], 2, { eventDate: "2027-12-03", holiday: true }, {})).toBe(28500);
    expect(closedDayExtra([castle, ocean, pack], 2, { eventDate: "2027-12-03", holiday: true }, { twoDayAddons: "addonsHalf" })).toBe(24250);
    expect(closedDayExtra([castle], 1.5, reg, { shabbosTimesByCategory: "Bounce Houses = 1.25" })).toBe(5000);
    expect(closedDayExtra([castle], 1.5, { eventDate: "2027-07-14", holiday: false }, { shabbosTimesByCategory: "Bounce Houses = 1.25" })).toBe(10000); // not a Friday
    expect(closedDayExtra([castle, ocean], 1.5, reg, { closedDayTimesByType: "Ocean Balls = 1" })).toBe(10000);
    expect(closedDayExtra([castle, ocean], 1.5, reg, { closedDayTimesByType: "Ocean Balls = 1", shabbosTimesByCategory: "Bounce Houses = 2" })).toBe(20000);
  });
  it("Y15: blank = today's rule; a list = only those Fridays", () => {
    expect(friMutzeOffered("2027-07-16", {} as never)).toBe(false);
    expect(friMutzeOffered("2027-07-16", { friMutzeDates: "2027-07-16" } as never)).toBe(true);
    expect(friMutzeOffered("2027-07-23", { friMutzeDates: "2027-07-16" } as never)).toBe(false);
  });
});

describe("Y18: reprice unpaid Thursday to Sunday bookings (money, Owner only, off)", () => {
  it("off (today): nothing listed; on: listed, and only the Owner's apply reprices an unpaid order", async () => {
    const [o] = await db.insert(schema.orders).values({ channel: "POS", eventDate: "2027-07-15", pickupDate: "2027-07-19", status: "PENDING_PAYMENT", offerNote: OFFER_NOTES.thuSun }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: bounce, qty: 1, unitPriceCents: 20000 });
    await recalcSubtotal(db, o.id);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].subtotalCents).toBe(30000); // kept (Q28)
    expect(await thuSunRepricePreview()).toEqual([]);
    await set("thuSunRepriceOn", true);
    expect(await thuSunRepricePreview()).toEqual([{ id: o.id, eventDate: "2027-07-15", rentalsNowCents: 30000, rentalsAfterCents: 20000 }]);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].subtotalCents).toBe(30000); // the preview saved nothing
    await expect(thuSunRepriceApply([o.id], { userId: 5, role: "secretary", name: "Sec" })).rejects.toThrow(/Only the Owner/);
    expect(await thuSunRepriceApply([o.id], { userId: null, role: "owner", name: "Owner" })).toBe(1);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].subtotalCents).toBe(20000);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.thu_sun_repriced"))).length).toBe(1);
    await set("thuSunRepriceOn", false);
  });
});

describe("Y19 Setup", () => {
  it("per category list (blank = today) and a temporary price until its last day", () => {
    const usual = (n: number) => 9000 + (n - 1) * 3500;
    expect(Y.setupByCategory([{ category: "Paddle Boats", qty: 2 }], {}, usual)).toBeNull();
    expect(Y.setupByCategory([{ category: "Paddle Boats", qty: 2 }, { category: "Bounce Houses", qty: 1 }], { setupPriceByCategory: "Paddle Boats = 2000" }, usual)).toBe(4000 + 9000);
    expect(Y.setupTempPrice({}, "2027-01-01")).toBeNull();
    expect(Y.setupTempPrice({ setupTempCents: "15000", setupTempUntil: "2027-01-31" }, "2027-01-01")).toBe(15000);
    expect(Y.setupTempPrice({ setupTempCents: "15000", setupTempUntil: "2027-01-31" }, "2027-02-01")).toBeNull();
  });
});
