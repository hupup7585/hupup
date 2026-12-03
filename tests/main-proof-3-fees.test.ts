import { describe, expect, it, vi } from "vitest";

/* Main proof 3 (Dec 3, 2026): checklist A108, A140-A143, A146, A150-A152, A158-A160, A162-A165, A189. Each behind its
   own Owner switch (or a choice at today's value); Off = today. Nothing is charged, refunded or sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems } from "@/lib/orders";
import { configDef } from "@/lib/config-registry";
import { feeLinesFor, parseFeeRules, addMissingFeeRules } from "@/lib/rule-types/fee-rules";
import { addWaiverInTx, waiverBackByDiscount, waiverOfferFor } from "@/lib/rule-types/damage-waiver";
import { minOrderForArea, minOrderProblem, parseMinOrderAreas } from "@/lib/order-thresholds";
import { milesBetween, parseMileRules, ruleQuote, stateOf, warehouseSpot } from "@/lib/delivery-miles";
import { deliveryRulesProblem } from "@/lib/delivery-rules";
import { deliveryQuote } from "@/lib/delivery-areas";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const D = SETTING_DEFAULTS as Record<string, unknown>;
let n = 0;
async function product(price: number, cat = "Bounce Houses", name?: string) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `${cat}`, sortOrder: n }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: name ?? `Fee Item ${n}`, priceCents: price, quantity: 9, active: true }).returning();
  return p;
}
async function book(items: { productId: number; qty: number }[]) {
  const r = await createOrderWithItems({ items, eventDate: "2031-06-02", channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.orderId;
}
const lines = async (orderId: number) => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId))).map((s) => [s.name, s.amountCents, s.taxable]);

describe("A150-A152, A164, A165, A189: automatic fees (feeRulesOn)", () => {
  it("starts Off, Owner's Payments group, the fee names are customer wording (draft until approved)", () => {
    expect([D.feeRulesOn, D.feeRules]).toEqual([false, ""]);
    expect(configDef("feeRules")?.wording).toBe(true);
    expect(configDef("feeRulesOn")?.group).toBe("Payments");
  });
  it("reads each kind of fee; problems name the line", () => {
    const r = parseFeeRules("surface concrete: Hard Surface Fee = $25\nsurface concrete and item Castle: Hard Surface Item Fee = $10 per item\nsandbags: Sandbag Fee = $3 each\nguests over 50: Large Party Fee = $30\nitem Castle: Cleaning Fee = $15 per item\ncategory Bounce Houses: Amusement Tax = 2% not taxed");
    expect(r.problem).toBeNull();
    expect(r.rules.map((x) => [x.name, x.amount, x.taxed])).toEqual([
      ["Hard Surface Fee", { kind: "dollars", cents: 2500, per: "order" }, true],
      ["Hard Surface Item Fee", { kind: "dollars", cents: 1000, per: "item" }, true],
      ["Sandbag Fee", { kind: "dollars", cents: 300, per: "each" }, true],
      ["Large Party Fee", { kind: "dollars", cents: 3000, per: "order" }, true],
      ["Cleaning Fee", { kind: "dollars", cents: 1500, per: "item" }, true],
      ["Amusement Tax", { kind: "percent", value: 2 }, false],
    ]);
    expect(parseFeeRules("surface lava: X = $1").problem).toMatch(/not a surface/);
    expect(parseFeeRules("item Castle: X = $1 each").problem).toMatch(/counts sandbags/);
  });
  it("which orders each fee fits", () => {
    const s = { feeRulesOn: true, feeRules: "surface concrete: Hard Surface Fee = $25\nsurface concrete and item Castle: Hard Surface Item Fee = $10 per item\nsandbags: Sandbag Fee = $3 each\nguests over 50: Large Party Fee = $30\nitem Castle: Cleaning Fee = $15 per item\ncategory Bounce Houses: Amusement Tax = 2% not taxed" };
    const o = { surfaceKey: "concrete", guests: 80, sandbags: 4, lines: [{ name: "Castle", category: "Bounce Houses", qty: 2, cents: 40000 }, { name: "Slide", category: "Slides", qty: 1, cents: 30000 }] };
    expect(feeLinesFor(s, o).map((f) => [f.name, f.amountCents, f.taxable])).toEqual([
      ["Hard Surface Fee", 2500, true], // A150
      ["Hard Surface Item Fee", 2000, true], // A151
      ["Sandbag Fee", 1200, true], // A152
      ["Large Party Fee", 3000, true], // A164
      ["Cleaning Fee", 3000, true], // A165
      ["Amusement Tax", 800, false], // A189
    ]);
    expect(feeLinesFor(s, { surfaceKey: "grass", guests: 10, sandbags: 0, lines: [{ name: "Slide", category: "Slides", qty: 1, cents: 30000 }] })).toEqual([]);
    expect(feeLinesFor({ ...s, feeRulesOn: false }, o)).toEqual([]);
  });
  it("on New Booking orders: Off = none; On = the fees the order fits; a guest count typed later adds its fee once", async () => {
    const p = await product(20000, "Bounce Houses", "Castle");
    await set("feeRules", "item Castle: Cleaning Fee = $15 per item\nguests over 50: Large Party Fee = $30");
    expect(await lines(await book([{ productId: p.id, qty: 2 }]))).toEqual([]);
    await set("feeRulesOn", true);
    const id = await book([{ productId: p.id, qty: 2 }]);
    expect(await lines(id)).toEqual([["Cleaning Fee", 3000, true]]);
    const { saveEventDetails } = await import("@/lib/event-details");
    await saveEventDetails(id, { guests: "80" }, null);
    expect(await lines(id)).toEqual([["Cleaning Fee", 3000, true], ["Large Party Fee", 3000, true]]);
    expect(await addMissingFeeRules(id, null)).toEqual([]); // never twice
    await set("feeRulesOn", false);
  });
});

describe("A155, A156: a staffing or attendant charge, taxed or not (the Services list, built Nov 30)", () => {
  it("the Owner adds an Attendant service with its price and taxed choice; added to an order it keeps them", async () => {
    const { addCatalogService, listCatalog } = await import("@/lib/service-catalog");
    const { addService } = await import("@/lib/order-services");
    await addCatalogService({ name: "Attendant", price: "40.00", taxable: false }, null);
    const svc = (await listCatalog({ activeOnly: true })).find((c) => c.name === "Attendant")!;
    expect([svc.priceCents, svc.taxable]).toEqual([4000, false]);
    const p = await product(20000, "Bounce Houses", "Attendant Castle");
    const id = await book([{ productId: p.id, qty: 1 }]);
    await addService(id, { name: svc.name, amount: (svc.priceCents / 100).toFixed(2), taxable: svc.taxable }, null);
    expect(await lines(id)).toEqual([["Attendant", 4000, false]]);
  });
});

describe("A108, A158, A159, A160: damage waiver choices", () => {
  it("A160 the waiver counts the item lines only (never delivery or services); A159 items left out", async () => {
    const a = await product(20000, "Bounce Houses", "Waiver Castle");
    const b = await product(10000, "Slides", "Waiver Slide");
    await set("damageWaiverOn", true);
    await set("damageWaiverPercent", "10");
    await set("damageWaiverLineName", "Damage Waiver");
    const id = await book([{ productId: a.id, qty: 1 }, { productId: b.id, qty: 1 }]);
    expect(await lines(id)).toEqual([["Damage Waiver", 3000, true]]);
    // a delivery fee and a service on the order do not count toward it
    const id2 = await book([{ productId: a.id, qty: 1 }]);
    await db.update(schema.orders).set({ deliveryFeeCents: 1500 }).where(eq(schema.orders.id, id2));
    await db.delete(schema.orderServices).where(eq(schema.orderServices.orderId, id2));
    await db.insert(schema.orderServices).values({ orderId: id2, name: "Setup", amountCents: 5000, taxable: true });
    expect(await addWaiverInTx(db as never, id2)).toBe(2000);
    await set("damageWaiverExcludedItems", "Waiver Slide");
    expect(await lines(await book([{ productId: a.id, qty: 1 }, { productId: b.id, qty: 1 }]))).toEqual([["Damage Waiver", 2000, true]]);
    await set("damageWaiverExcludedItems", "");
  });
  it("A158 optional: not added by itself; offered in the order's Add Service list; Off = added as today", async () => {
    expect(D.damageWaiverOptional).toBe(false);
    const a = await product(20000, "Bounce Houses", "Optional Castle");
    await set("damageWaiverOptional", true);
    const id = await book([{ productId: a.id, qty: 1 }]);
    expect(await lines(id)).toEqual([]);
    expect(await waiverOfferFor(id)).toEqual({ id: "damage-waiver", name: "Damage Waiver", amountCents: 2000, taxed: true });
    await set("damageWaiverOptional", false);
    expect(await waiverOfferFor(id)).toBeNull();
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/services-actions.ts", "utf8")).toContain('"damage-waiver"');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("waiverOfferFor(o.id)");
  });
  it("A108 the waiver given back as a discount line: Off refused; On a discount of the same amount, nothing refunded", async () => {
    expect(D.waiverRefundByDiscountOn).toBe(false);
    const a = await product(20000, "Bounce Houses", "Back Castle");
    const id = await book([{ productId: a.id, qty: 1 }]);
    expect((await waiverBackByDiscount(id, null, "")).ok).toBe(false);
    await set("waiverRefundByDiscountOn", true);
    expect(await waiverBackByDiscount(id, null, "")).toEqual({ ok: true, cents: 2000 });
    expect(await lines(id)).toEqual([["Damage Waiver", 2000, true], ["Discount", -2000, true]]);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.paidCents).toBe(0);
    await set("waiverRefundByDiscountOn", false);
    await set("damageWaiverOn", false);
  });
});

describe("A162, A163: minimum order by area and measured on the rentals or the total", () => {
  it("Off and empty = today; a ZIP or town minimum wins; total measures the whole total", () => {
    expect([D.minOrderByArea, D.minOrderMeasure]).toEqual(["", "rentals"]);
    const s = { minOrderOn: true, minOrderDollars: "150", minOrderByArea: "ZIP 10950: $300\nTown Harriman: $100" };
    expect(parseMinOrderAreas("ZIP 1095: $3").problem).toMatch(/exactly 5 digits/);
    expect(minOrderForArea(s, "5 Main St, Monroe, NY 10950")).toEqual({ cents: 30000, label: "ZIP 10950" });
    expect(minOrderProblem(s, 20000, { address: "5 Main St, Monroe, NY 10950" })).toMatch(/minimum order for ZIP 10950 is \$300.00/);
    expect(minOrderProblem(s, 12000, { address: "1 Elm St, Harriman, NY 10926" })).toBeNull();
    expect(minOrderProblem(s, 12000, { address: "1 Elm St, Goshen, NY 10924" })).toMatch(/minimum order is \$150.00/);
    expect(minOrderProblem({ ...s, minOrderMeasure: "total" }, 12000, { address: "1 Elm St, Goshen, NY 10924", totalCents: 16000 })).toBeNull();
    expect(minOrderProblem({ ...s, minOrderOn: false }, 1, { address: "x 10950" })).toBeNull();
  });
  it("New Booking passes the address and, only for total, the quote's total", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    expect(src).toContain("minOrderProblem(stMin, await rentalsCents(items), { address: input.address, totalCents })");
    expect(src).toContain("minOrderOnTotal(stMin) ?");
  });
});

describe("A140-A143, A146: delivery rules by state and miles, and the rule order", () => {
  it("defaults: Off, no warehouse, written order", () => {
    expect([D.deliveryMilesOn, D.warehouseLatLng, D.deliveryRuleOrder]).toEqual([false, "", "written"]);
  });
  it("reads the new lines; the save check accepts them and still refuses paid distance lines", () => {
    expect(parseMileRules("State NY: $20\nMiles 0-10: $15\nPer mile round trip: $2\nMax miles: 30").map((r) => r.type)).toEqual(["state", "miles", "perMile", "maxMiles"]);
    expect(deliveryRulesProblem("ZIP 10950: $12\nState NY: $20\nMiles 0-10: $15\nPer mile: $2\nMax miles: 30")).toBeNull();
    expect(deliveryRulesProblem("Distance 0-5 miles: $10")).toMatch(/paid map service/);
    expect(deliveryRulesProblem("Miles 10-5: $15")).toMatch(/bigger/);
    expect(stateOf("5 Main St, Monroe, NY 10950")).toBe("NY");
    expect(warehouseSpot("41.34, -74.17")).toEqual({ lat: 41.34, lng: -74.17 });
    expect(Math.round(milesBetween({ lat: 41.34, lng: -74.17 }, { lat: 41.34, lng: -74.0 }))).toBe(9);
  });
  it("A140 state, A141 bands, A142 per mile, A146 max distance, A143 order", async () => {
    const miles = (m: number) => async () => m;
    const base = { deliveryMilesOn: true, warehouseLatLng: "41.34, -74.17" };
    const addr = "5 Main St, Goshen, NY 10924";
    expect(await ruleQuote(addr, { deliveryRules: "State NY: $20" }, null, miles(5))).toEqual({ cents: 2000, label: "State NY" });
    expect(await ruleQuote(addr, { ...base, deliveryRules: "Miles 0-10: $15\nMiles 10-20: $25" }, null, miles(12))).toEqual({ cents: 2500, label: "10 to 20 miles" });
    expect(await ruleQuote(addr, { ...base, deliveryRules: "Per mile round trip: $2" }, null, miles(7.5))).toEqual({ cents: 3000, label: "Per mile, round trip (7.5 miles)" });
    expect(await ruleQuote(addr, { ...base, deliveryRules: "Max miles: 30\nState NY: $20" }, null, miles(31))).toEqual({ outside: true, label: "Max 30 miles" });
    // distance lines do nothing while their switch is off
    expect(await ruleQuote(addr, { deliveryRules: "Miles 0-10: $15" }, null, miles(5))).toBeNull();
    // A143: written order (today) vs the checklist's order
    const rules = "State NY: $20\nMiles 0-10: $15\nZIP 10924: $12";
    const zip = { cents: 1200, label: "ZIP 10924", line: 2, type: "zip" as const };
    expect(await ruleQuote(addr, { ...base, deliveryRules: rules }, zip, miles(5))).toEqual({ cents: 2000, label: "State NY" });
    expect(await ruleQuote(addr, { ...base, deliveryRules: rules, deliveryRuleOrder: "zip-distance-state-mile" }, zip, miles(5))).toEqual({ cents: 1200, label: "ZIP 10924" });
    expect(await ruleQuote(addr, { ...base, deliveryRules: "State NY: $20\nMiles 0-10: $15", deliveryRuleOrder: "zip-distance-state-mile" }, null, miles(5))).toEqual({ cents: 1500, label: "0 to 10 miles" });
  });
  it("the delivery quote every channel uses takes a state rule, with no map service", async () => {
    await set("deliveryRulesOn", true);
    await set("deliveryRules", "State NY: $22");
    const s = await getSettings();
    const fetcher = (() => { throw new Error("no map service"); }) as unknown as typeof fetch;
    expect(await deliveryQuote("5 Main St, Goshen, NY 10924", s as never, fetcher)).toMatchObject({ ok: true, feeCents: 2200, zone: "State NY", fixed: true });
    await set("deliveryRulesOn", false);
  });
});
