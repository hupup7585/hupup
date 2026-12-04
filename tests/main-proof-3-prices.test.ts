import { describe, expect, it, vi } from "vitest";

/* Main proof 3 (Dec 3, 2026): checklist A110, A112, A114-A117, A121, A122, A124, A131, A135, A170-A174, A179, A181,
   A186, A187, A192, A193, A241, A242. Each is behind its own Owner switch (or a choice at today's value); Off = today's
   price to the cent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems, recalcSubtotal } from "@/lib/orders";
import { parseRateRules, rateRuleTargets, rentalHours, type RateLine } from "@/lib/rule-types/rate-rules";
import { extraCategoriesOf, listedUnder, parseExtraCategories } from "@/lib/extra-categories";
import { evalPriceFormula, formulaToAmount } from "@/lib/price-formula";
import { shownPriceCents, taxPerLine } from "@/lib/tax-lines";
import { taxPercentFor } from "@/lib/fees-tax";
import { couponLines, couponRuleRefusal, findCoupon, parseCoupons } from "@/lib/coupons";
import { addDiscount } from "@/lib/order-discounts";
import { exemptReasonOf, exemptReasons, setExemptReason } from "@/lib/tax-exempt-reasons";
import { parseEventDetails } from "@/lib/event-details";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const D = SETTING_DEFAULTS as Record<string, unknown>;
const line = (over: Partial<RateLine> = {}): RateLine => ({ key: 1, productId: 12, name: "Castle Bounce House", category: "Bounce Houses", qty: 1, unitPriceCents: 20000, ...over });
const priceOf = (rules: string, ctx: Parameters<typeof rateRuleTargets>[1], l: RateLine = line()) => rateRuleTargets([l], ctx, { rateRulesOn: true, rateRules: rules }).get(l.key)?.cents ?? null;

describe("A110-A124, A193, A241, A242: more item price rules (rateRulesOn)", () => {
  it("starts Off with no rules; Off = no line changes even with rules typed in", () => {
    expect([D.rateRulesOn, D.rateRules]).toEqual([false, ""]);
    expect(rateRuleTargets([line()], { eventDate: "2031-06-02" }, { rateRulesOn: false, rateRules: "Castle Bounce House: fixed = $99" }).size).toBe(0);
  });
  it("reads every kind; problems name the line", () => {
    const r = parseRateRules("Castle Bounce House: hour = $40\nCastle Bounce House: min 3 hours = $150\nCastle Bounce House: extra half hour = $20\ncategory Water Slides: fixed = $250\ntemplate Weekly: week = 80%\nCastle Bounce House: use Weekly\ntime 5:00 PM-11:00 PM = 120%\nzip 10950 = 110%\ntown Monroe = 95%\ntype School = 90%\nParty Pack: contents = 90%");
    expect(r.problem).toBeNull();
    expect(r.rules.map((x) => x.kind)).toEqual(["hour", "min", "extraHalf", "fixed", "week", "time", "zip", "town", "type", "contents"]);
    expect(r.uses.get("castle bounce house")).toEqual(["weekly"]);
    expect(parseRateRules("hour = $40").problem).toMatch(/Line 1: this rule needs an item/);
    expect(parseRateRules("Castle: weekly = $40").problem).toMatch(/^Line 1: start with hour/);
    expect(parseRateRules("Castle: extra hour = 10%").problem).toMatch(/needs a dollar price/);
  });
  it("A110 hourly rate and A116 minimum hours then extra hours or half-hours", () => {
    const ctx = { eventDate: "2031-06-02", startTime: "1:00 PM", endTime: "6:30 PM" };
    expect(rentalHours(ctx)).toBe(5.5);
    expect(priceOf("Castle Bounce House: hour = $40", ctx)).toBe(22000);
    expect(priceOf("Castle Bounce House: hour = $40", { eventDate: "2031-06-02" })).toBeNull(); // no rental times = no hourly price
    expect(priceOf("Castle Bounce House: min 3 hours = $150\nCastle Bounce House: extra hour = $40", ctx)).toBe(15000 + 3 * 4000);
    expect(priceOf("Castle Bounce House: min 3 hours = $150\nCastle Bounce House: extra half hour = $20", ctx)).toBe(15000 + 5 * 2000);
    expect(priceOf("Castle Bounce House: min 3 hours = $150", { ...ctx, endTime: "3:00 PM" })).toBe(15000);
  });
  it("A112 weekly and monthly rates, A115 fixed price, A117 overnight", () => {
    expect(priceOf("Castle Bounce House: week = $500", { eventDate: "2031-06-02", spanDays: 9 })).toBe(50000 + 2 * 20000);
    expect(priceOf("Castle Bounce House: week = $500", { eventDate: "2031-06-02", spanDays: 3 })).toBeNull();
    expect(priceOf("Castle Bounce House: month = $1500", { eventDate: "2031-06-02", spanDays: 31 })).toBe(150000 + 20000);
    expect(priceOf("Castle Bounce House: fixed = $200", { eventDate: "2031-06-02", spanDays: 4 })).toBe(20000);
    expect(priceOf("Castle Bounce House: overnight = +$50", { eventDate: "2031-06-02", pickupDate: "2031-06-03" })).toBe(25000);
    expect(priceOf("Castle Bounce House: overnight = +$50", { eventDate: "2031-06-02", pickupDate: "2031-06-02" })).toBeNull();
  });
  it("A121 time of day, A122 area, A124 customer type", () => {
    expect(priceOf("time 5:00 PM-11:00 PM = 120%", { eventDate: "2031-06-02", startTime: "6:00 PM" })).toBe(24000);
    expect(priceOf("time 5:00 PM-11:00 PM = 120%", { eventDate: "2031-06-02", startTime: "10:00 AM" })).toBeNull();
    expect(priceOf("zip 10950 = 110%", { eventDate: "2031-06-02", address: "5 Main St, Monroe, NY 10950" })).toBe(22000);
    expect(priceOf("town Harriman = 90%", { eventDate: "2031-06-02", address: "5 Main St, Harriman, NY 10926" })).toBe(18000);
    expect(priceOf("type School = 90%", { eventDate: "2031-06-02", customerType: "School" })).toBe(18000);
    expect(priceOf("type School = 90%", { eventDate: "2031-06-02", customerType: "Residential" })).toBeNull();
  });
  it("A114 templates for many items, A193 a category's price (with A192 extra categories); the item's own line wins", () => {
    const rules = "template Flat Day: fixed = $175\nCastle Bounce House: use Flat Day\nPrincess House: use Flat Day";
    expect(priceOf(rules, { eventDate: "2031-06-02" })).toBe(17500);
    expect(priceOf(rules, { eventDate: "2031-06-02" }, line({ name: "Princess House" }))).toBe(17500);
    expect(priceOf(`${rules}\nCastle Bounce House: fixed = $160`, { eventDate: "2031-06-02" })).toBe(16000);
    expect(priceOf("category Water Rides: fixed = $250", { eventDate: "2031-06-02" })).toBeNull();
    expect(priceOf("category Water Rides: fixed = $250", { eventDate: "2031-06-02", extraCategories: () => ["water rides"] })).toBe(25000);
    // laser tag and paddle boats keep their own rules
    expect(priceOf("category Laser Tag: fixed = $1", { eventDate: "2031-06-02" }, line({ category: "Laser Tag" }))).toBeNull();
  });
  it("A242 a package priced by its contents, A241 below the sum of its items", () => {
    const ctx = { eventDate: "2031-06-02", contentsCents: (pid: number) => (pid === 12 ? 45000 : null) };
    expect(priceOf("Castle Bounce House: contents = 100%", ctx)).toBe(45000);
    expect(priceOf("Castle Bounce House: contents = 90%", ctx)).toBe(40500);
    expect(priceOf("Castle Bounce House: contents = 90%", { eventDate: "2031-06-02" })).toBeNull();
  });
  it("saved orders: Off = the Catalog price; On = the rule from the order's own rental times, type and address; Off again = back", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Proof3 Houses", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Proof3 Castle", priceCents: 20000, quantity: 5, active: true }).returning();
    const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: "2031-06-02", channel: "POS", status: "PENDING_PAYMENT" });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const sub = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)))[0].subtotalCents;
    await db.update(schema.orders).set({ eventDetails: { startTime: "1:00 PM", endTime: "5:00 PM" } }).where(eq(schema.orders.id, r.orderId));
    await set("rateRules", "Proof3 Castle: hour = $40");
    await recalcSubtotal(db as never, r.orderId);
    expect(await sub()).toBe(20000);
    await set("rateRulesOn", true);
    await recalcSubtotal(db as never, r.orderId);
    expect(await sub()).toBe(16000);
    await recalcSubtotal(db as never, r.orderId); // priced again: never stacks
    expect(await sub()).toBe(16000);
    await set("rateRulesOn", false);
    await recalcSubtotal(db as never, r.orderId);
    expect(await sub()).toBe(20000);
  });
  it("Rental Starts and Rental Ends are staff event details, checked like the delivery window", () => {
    const fd = new FormData();
    fd.set("startTime", "1pm");
    fd.set("endTime", "17:30");
    expect(parseEventDetails(fd)).toEqual({ startTime: "1:00 PM", endTime: "5:30 PM" });
    fd.set("endTime", "11am");
    expect(() => parseEventDetails(fd)).toThrow(/Rental Ends must be after Rental Starts/);
  });
});

describe("A192: items in more than one category (extraCategoriesOn)", () => {
  it("Off = only its own category; On = also its extra categories; the website page reads it", async () => {
    expect([D.extraCategoriesOn, D.extraCategories]).toEqual([false, ""]);
    expect(parseExtraCategories("Castle Bounce House: Water Rides, Party Packages\n#12: Slides").map.get("#12")).toEqual(["slides"]);
    expect(parseExtraCategories("no colon").problem).toMatch(/^Line 1/);
    const s = { extraCategories: "Castle Bounce House: Water Rides\n#12: Slides" };
    expect(extraCategoriesOf({ ...s, extraCategoriesOn: false }, { id: 12, name: "Castle Bounce House" })).toEqual([]);
    expect(extraCategoriesOf({ ...s, extraCategoriesOn: true }, { id: 12, name: "Castle Bounce House" })).toEqual(["water rides", "slides"]);
    expect(listedUnder({ ...s, extraCategoriesOn: true }, { id: 12, name: "Castle Bounce House" }, "Water Rides")).toBe(true);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/categories/[category]/page.tsx", "utf8")).toContain("listedUnder(");
  });
});

describe("A135: a short sum in the Price by Hand box (priceFormulaOn)", () => {
  it("works out sums to the cent; never code; Off = the typed text unchanged", async () => {
    expect(D.priceFormulaOn).toBe(false);
    expect([evalPriceFormula("3 * 85 - 10%"), evalPriceFormula("(250 + 40) / 2"), evalPriceFormula("$1,000 + 5%"), evalPriceFormula("2*(3")]).toEqual([22950, 14500, 105000, null]);
    expect(evalPriceFormula("process.exit()")).toBeNull();
    expect(evalPriceFormula("5 - 10")).toBeNull(); // below $0
    expect(formulaToAmount({ priceFormulaOn: false }, "3 * 85")).toBe("3 * 85");
    expect(formulaToAmount({ priceFormulaOn: true }, "3 * 85")).toBe("255.00");
    expect(formulaToAmount({ priceFormulaOn: true }, "150")).toBe("150");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/hand-price-actions.ts", "utf8")).toContain("formulaToAmount(");
  });
});

describe("A179, A186, A187: tax by origin or destination, tax per line, prices with or without tax", () => {
  it("A179 destination (today) uses the zone rate; origin uses the business's rate", () => {
    expect(D.taxBasis).toBe("destination");
    const s = { salesTaxPercent: "8.125", taxRatesByZone: JSON.stringify([{ zone: "Kiryas Joel", percent: "8.375" }]) };
    expect(taxPercentFor("Kiryas Joel", s)).toBe("8.375");
    expect(taxPercentFor("Kiryas Joel", { ...s, taxBasis: "origin" })).toBe("8.125");
  });
  it("A186 each line's part of the order's tax adds up to the stored tax; untaxed lines carry none", () => {
    expect(D.taxPerLineOn).toBe(false);
    const parts = taxPerLine([{ label: "Castle", cents: 20000, taxed: true }, { label: "Slide", cents: 10001, taxed: true }, { label: "Delivery", cents: 1500, taxed: false }], 2438);
    expect(parts.map((p) => p.taxCents)).toEqual([1625, 813, 0]);
    expect(parts.reduce((n, p) => n + p.taxCents, 0)).toBe(2438);
  });
  it("A187 added (today) or included", () => {
    expect(D.priceTaxDisplay).toBe("added");
    expect(shownPriceCents(20000, "8.125", { priceTaxDisplay: "added" })).toBe(20000);
    expect(shownPriceCents(20000, "8.125", { priceTaxDisplay: "included" })).toBe(21625);
  });
});

async function order(price = 20000, day = "2031-06-02") {
  const [c] = await db.insert(schema.categories).values({ name: `P3 Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `P3 Item ${Math.random().toString(36).slice(2, 7)}`, priceCents: price, quantity: 5, active: true }).returning();
  const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { orderId: r.orderId, product: p };
}

describe("A131: discount before or after tax (discountAfterTaxOn)", () => {
  it("Off (today): the discount line is taxed (it lowers the taxed amount); On: not taxed (after tax)", async () => {
    expect(D.discountAfterTaxOn).toBe(false);
    const a = await order();
    await addDiscount(a.orderId, { type: "amount", value: "10" }, null);
    const la = await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, a.orderId));
    expect(la.map((s) => [s.amountCents, s.taxable])).toEqual([[-1000, true]]);
    await set("discountAfterTaxOn", true);
    const b = await order();
    await addDiscount(b.orderId, { type: "amount", value: "10" }, null);
    const lb = await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, b.orderId));
    expect(lb.map((s) => [s.amountCents, s.taxable])).toEqual([[-1000, false]]);
    await set("discountAfterTaxOn", false);
  });
});

describe("A170-A174: coupon conditions (couponRulesOn)", () => {
  it("reads the conditions after semicolons; old lines are unchanged", () => {
    expect(D.couponRulesOn).toBe(false);
    const { coupons, problem } = parseCoupons("SUMMER10 = 10% until 2031-08-31; from 2031-06-01; min $200; items Castle Bounce House, #12; days Mon, Tue; uses 50; per customer 1\nWELCOME = $25");
    expect(problem).toBeNull();
    expect(coupons[0].rules).toEqual({ from: "2031-06-01", minCents: 20000, items: ["castle bounce house", "#12"], days: [1, 2], uses: 50, perCustomer: 1, only: [], perUnit: false });
    expect(coupons[1]).toEqual({ code: "WELCOME", type: "amount", value: "25", until: null });
    expect(parseCoupons("A1B = 10%; days Funday").problem).toMatch(/not a weekday/);
  });
  it("each condition refuses with its reason while on; Off = a coupon with conditions is refused (one module with Main proof 2 CR-B60)", () => {
    const c = parseCoupons("SUMMER10 = 10%; from 2031-06-01; min $200; items Castle Bounce House; days Mon; uses 2; per customer 1").coupons[0];
    const o = { eventDate: "2031-06-02", rentalsCents: 30000, lines: [{ name: "Castle Bounce House", productId: 5, cents: 20000 }, { name: "Slide", productId: 6, cents: 10000 }], usedInAll: 0, usedByCustomer: 0 };
    const on = { couponRulesOn: true };
    expect(couponRuleRefusal(on, c, o, "2031-06-01")).toBeNull();
    expect(couponRuleRefusal(on, c, o, "2031-05-31")).toMatch(/starts on 2031-06-01/); // A170
    expect(couponRuleRefusal(on, c, { ...o, usedInAll: 2 }, "2031-06-01")).toMatch(/limit/); // A171
    expect(couponRuleRefusal(on, c, { ...o, usedByCustomer: 1 }, "2031-06-01")).toMatch(/This customer already used/); // A171
    expect(couponRuleRefusal(on, c, { ...o, rentalsCents: 19999 }, "2031-06-01")).toMatch(/at least \$200.00/); // A172
    expect(couponRuleRefusal(on, c, { ...o, lines: [o.lines[1]] }, "2031-06-01")).toMatch(/only for certain items/); // A173
    expect(couponLines(c, o).map((l) => l.name)).toEqual(["Castle Bounce House"]);
    expect(couponRuleRefusal(on, c, { ...o, eventDate: "2031-06-03" }, "2031-06-01")).toMatch(/only for bookings on Mon/); // A174
    expect(couponRuleRefusal({ couponRulesOn: false }, c, { ...o, rentalsCents: 1 }, "2031-05-01")).toMatch(/coupon conditions are off/);
  });
  it("Add Discount: On, a percent coupon for some items counts only their lines; its use limit is counted", async () => {
    const a = await order(20000, "2031-06-02");
    const [item] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, a.orderId));
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, item.productId));
    await set("couponsOn", true);
    await set("couponCodes", `HALF = 50%; items ${p.name}; uses 1`);
    expect(findCoupon({ couponsOn: true, couponCodes: `HALF = 50%; items ${p.name}; uses 1` }, "half", "2031-01-01").ok).toBe(false); // Off: refused, never given unchecked
    expect(findCoupon({ couponsOn: true, couponRulesOn: true, couponCodes: `HALF = 50%; items ${p.name}; uses 1` }, "half", "2031-01-01").ok).toBe(true);
    await set("couponRulesOn", true);
    const r = await addDiscount(a.orderId, { type: "amount", value: "0", coupon: "HALF" }, null);
    expect(r.cents).toBe(10000);
    const b = await order(20000, "2031-06-02");
    await expect(addDiscount(b.orderId, { type: "amount", value: "0", coupon: "HALF" }, null)).rejects.toThrow(/limit|only for certain items/);
    await set("couponRulesOn", false);
    await set("couponsOn", false);
  });
});

describe("A181: tax exempt reasons (taxExemptReasonsOn)", () => {
  it("Off refuses; On keeps a reason from the list on an exempt order, logged", async () => {
    expect(D.taxExemptReasonsOn).toBe(false);
    expect(exemptReasons(D.taxExemptReasons)).toEqual(["Exempt Organization", "Resale", "Government Agency"]);
    const a = await order();
    expect((await setExemptReason(a.orderId, "Resale", null)).ok).toBe(false);
    await set("taxExemptReasonsOn", true);
    expect(await setExemptReason(a.orderId, "Resale", null)).toEqual({ ok: false, message: "Tick Tax Exempt first." });
    await db.update(schema.orders).set({ taxExempt: true }).where(eq(schema.orders.id, a.orderId));
    expect(await setExemptReason(a.orderId, "resale", null)).toEqual({ ok: true });
    expect(await exemptReasonOf(a.orderId)).toBe("Resale");
    expect((await setExemptReason(a.orderId, "Charity", null)).ok).toBe(false);
    const log = await db.execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'order.exempt_reason'`);
    expect(Number((log.rows[0] as { n: number }).n)).toBe(1);
    await set("taxExemptReasonsOn", false);
  });
});
