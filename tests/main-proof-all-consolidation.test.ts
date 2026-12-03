import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Main proof consolidation (Dec 3, 2026; docs/proof/main-proof-summary.md): the four Main proof branches merged with no
 * duplicate feature and no clashing switch key. This file proves the de-duplication decisions: the removed switches are
 * gone, the kept ones start Off, and the features that share a screen or a step compose with everything On. Test data
 * only, in an in-memory database.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { checkCoupons, couponRuleRefusal, findCoupon, parseCoupons, perUnitValue } from "@/lib/coupons";
import { lineRuleTargets, type RuleLine } from "@/lib/rule-types/line-prices";
import { packingTotals, withHiddenParts } from "@/lib/packing-list";
import { pullSheetPackLines } from "@/lib/pull-sheet-extras";

const D = SETTING_DEFAULTS as Record<string, unknown>;
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never);
  clearSettingsCache();
};

describe("no duplicate switch: the removed keys are gone and the kept ones start Off", () => {
  const removed = ["orderEditLockOn", "orderBuffersOn", "rentalBufferBeforeDays", "packingListAccessoriesOn"];
  const kept = ["editLockOn", "orderBufferDaysOn", "rentalBuffersOn", "couponRulesOn", "rateRulesOn", "durationPricingOn", "customerPriceListsOn", "packingListPartsOn", "pullSheetItemsOn", "photoTypesOn", "textSecondNumberOn"];
  it.each(removed)("%s is not a setting, not in All Settings and has no explanation", (k) => {
    expect(k in D).toBe(false);
    expect(configDef(k)).toBeFalsy();
    expect(k in CONFIG_EXPLANATIONS).toBe(false);
  });
  it.each(kept)("%s starts Off, is in All Settings and is explained once", (k) => {
    expect(D[k]).toBe(false);
    expect(configDef(k)?.mode).toBe("edit");
    expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS]).toBeTruthy();
  });
  it("every switch key is declared once in settings.ts, config-registry.ts and config-explanations.ts", () => {
    for (const f of ["src/lib/settings.ts", "src/lib/config-registry.ts", "src/lib/config-explanations.ts"]) {
      const src = readFileSync(f, "utf8");
      for (const k of [...kept, "couponRulesOn"]) expect(src.match(new RegExp(`^  ${k}: `, "gm"))?.length ?? 0, `${f}: ${k}`).toBe(1);
    }
  });
});

describe("one coupon-conditions module (Main proof 2 CR-B60 and Main proof 3 A170-A174)", () => {
  it("today's lines read as before; both ways of writing conditions read into one shape", () => {
    expect(parseCoupons("SUMMER10 = 10%\nWELCOME = $25 until 2027-08-31").coupons).toEqual([
      { code: "SUMMER10", type: "percent", value: "10", until: null },
      { code: "WELCOME", type: "amount", value: "25", until: "2027-08-31" },
    ]);
    const spaced = parseCoupons("ALL = $5 per unit items 12 from 2027-04-01 until 2027-05-31 min $100 uses 20 per customer 2 days Mon, Tue only 8455550101").coupons[0];
    const semi = parseCoupons("ALL = $5 until 2027-05-31; per unit; items #12; from 2027-04-01; min $100; uses 20; per customer 2; days Mon, Tue; only 8455550101").coupons[0];
    expect(spaced).toEqual(semi);
    expect(spaced.rules).toEqual({ from: "2027-04-01", minCents: 10000, items: ["#12"], days: [1, 2], uses: 20, perCustomer: 2, only: ["8455550101"], perUnit: true });
    expect(checkCoupons("BAD = 10% per unit")).toMatch(/dollar amount/);
  });
  it("Off: a coupon with conditions is refused (never given unchecked); one without works as today", () => {
    const s = { couponsOn: true, couponCodes: "PLAIN = $5\nCOND = $5; min $100" };
    expect(findCoupon(s, "plain", "2027-05-03").ok).toBe(true);
    expect(findCoupon(s, "cond", "2027-05-03")).toMatchObject({ ok: false, message: expect.stringMatching(/conditions are off/) });
  });
  it("On, all conditions together: each refuses with its reason; when all are met, per unit counts the listed item's units", () => {
    const s = { couponsOn: true, couponRulesOn: true, couponCodes: "ALL = $5 per unit items 12 from 2027-04-01 min $100 uses 20 per customer 2 days Mon only 8455550101" };
    const c = parseCoupons(s.couponCodes).coupons[0];
    const o = { eventDate: "2027-05-03", rentalsCents: 30000, lines: [{ productId: 12, qty: 3, name: "Castle", cents: 30000 }, { productId: 13, qty: 2, name: "Slide", cents: 0 }], customerPhone: "+18455550101", usedInAll: 0, usedByCustomer: 0 };
    expect(couponRuleRefusal(s, c, o, "2027-05-01")).toBeNull();
    expect(perUnitValue(c, o)).toBe("15.00");
    expect(findCoupon(s, "ALL", "2027-05-01", o)).toMatchObject({ ok: true, coupon: { value: "15.00" } });
    expect(couponRuleRefusal(s, c, o, "2027-03-01")).toMatch(/starts on/);
    expect(couponRuleRefusal(s, c, { ...o, rentalsCents: 100 }, "2027-05-01")).toMatch(/at least \$100/);
    expect(couponRuleRefusal(s, c, { ...o, usedInAll: 20 }, "2027-05-01")).toMatch(/its limit/);
    expect(couponRuleRefusal(s, c, { ...o, usedByCustomer: 2 }, "2027-05-01")).toMatch(/This customer already used/);
    expect(couponRuleRefusal(s, c, { ...o, customerPhone: "+18455559999" }, "2027-05-01")).toMatch(/certain customers/);
    expect(couponRuleRefusal(s, c, { ...o, eventDate: "2027-05-04" }, "2027-05-01")).toMatch(/only for bookings on Mon/);
    expect(couponRuleRefusal(s, c, { ...o, lines: [o.lines[1]] }, "2027-05-01")).toMatch(/certain items/);
  });
});

describe("one price step: customer price, then day and season price, then rate rule; never two on one line", () => {
  const line = (key: number, name: string): RuleLine => ({ key, productId: key, name, category: "Bounce Houses", qty: 1, unitPriceCents: 10000 });
  const all = {
    customerPriceListsOn: true,
    customerPriceList: "(845) 555-0199: Castle = $120",
    durationPricingOn: true,
    durationPriceRules: "Castle: Friday to Sunday = 110%\nSlide: Friday to Sunday = 110%",
    rateRulesOn: true,
    rateRules: "Castle: type School = 90%\nSlide: type School = 90%\nMaze: type School = 90%",
  };
  const ctx = { eventDate: "2027-09-05", phone: "+18455550199", customerType: "School" }; // a Sunday
  it("with every pricing switch On, each line gets exactly the first rule that applies, from today's price", () => {
    const t = lineRuleTargets([line(1, "Castle"), line(2, "Slide"), line(3, "Maze"), line(4, "Ball Pit")], ctx, all, () => null);
    expect(t.get(1)).toMatchObject({ cents: 12000, why: expect.stringMatching(/^Customer price list/) });
    expect(t.get(2)).toMatchObject({ cents: 11000, why: expect.stringMatching(/^Day and season price/) });
    expect(t.get(3)).toMatchObject({ cents: 9000, why: expect.stringMatching(/^Rate rule/) });
    expect(t.has(4)).toBe(false);
  });
  it("every pricing switch Off: no line changes, whatever is written", () => {
    expect(lineRuleTargets([line(1, "Castle"), line(2, "Slide"), line(3, "Maze")], ctx, { ...all, customerPriceListsOn: false, durationPricingOn: false, rateRulesOn: false }, () => null).size).toBe(0);
  });
  it("customer-type prices are written one way only (rate rules), not in the customer price list", () => {
    expect(readFileSync("src/lib/rule-types/line-prices.ts", "utf8")).not.toMatch(/\^type\\s\+/);
  });
});

describe("the packing list: accessories and package contents (packingListPartsOn) and free extras (pullSheetItemsOn) compose", () => {
  let house = 0;
  let blower = 0;
  let pack = 0;
  let slide = 0;
  beforeAll(async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Proof Consolidation", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const add = async (name: string) => (await db.insert(schema.products).values({ categoryId: c.id, name, priceCents: 1000, quantity: 5, active: true }).returning())[0].id;
    house = await add("Castle");
    blower = await add("Blower");
    pack = await add("Party Pack");
    slide = await add("Slide");
  });
  it("all On together: each line once, the booked items, their accessories, the package contents and the free extras", async () => {
    await set("packingListOn", true);
    await set("packingListPartsOn", true);
    await set("pullSheetItemsOn", true);
    await set("accessoryNeeds", JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }));
    await set("packageContents", JSON.stringify({ [pack]: { [slide]: 1, [blower]: 1 } }));
    const items = [{ orderId: 1, productId: house, qty: 2, name: "Castle" }, { orderId: 1, productId: blower, qty: 1, name: "Blower" }, { orderId: 2, productId: pack, qty: 1, name: "Party Pack" }];
    const stops = [{ o: { id: 1, eventDetails: { pullSheetItems: [{ name: "Extension cord", qty: 2 }] } }, stop: "delivery" as const }, { o: { id: 2, eventDetails: {} }, stop: "delivery" as const }];
    const lines = [...(await withHiddenParts(items)), ...pullSheetPackLines(stops, { pullSheetItemsOn: true })];
    const out = packingTotals(stops, lines).out;
    expect(out).toEqual([
      { name: "Blower", qty: 1 },
      { name: "Blower (with Castle)", qty: 2 },
      { name: "Castle", qty: 2 },
      { name: "Extension cord (not charged)", qty: 2 },
      { name: "Party Pack", qty: 1 },
      { name: "Party Pack 1. Blower", qty: 1 },
      { name: "Party Pack 2. Slide", qty: 1 },
    ]);
    expect(new Set(out.map((l) => l.name)).size).toBe(out.length);
    // Off again: the booked items only, as today
    await set("packingListPartsOn", false);
    expect(packingTotals(stops, [...(await withHiddenParts(items)), ...pullSheetPackLines(stops, { pullSheetItemsOn: false })]).out).toEqual([
      { name: "Blower", qty: 1 },
      { name: "Castle", qty: 2 },
      { name: "Party Pack", qty: 1 },
    ]);
    for (const k of ["packingListOn", "pullSheetItemsOn"]) await set(k, false);
    await set("accessoryNeeds", "");
    await set("packageContents", "");
  });
  it("Deliveries builds the list in one call from both", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("pl.packingTotals(stops, [...(await pl.withHiddenParts(items)), ...pullExtras])");
    expect(page.match(/packingTotals\(/g)?.length).toBe(1);
  });
});

describe("migrations 0191 and 0192 are both in the journal, in order", () => {
  it("idx 191 then 192 with their times", () => {
    const j = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
    const idx = j.entries.map((e) => e.idx);
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(j.entries.find((e) => e.idx === 191)).toMatchObject({ tag: "0191_record_profiles", when: 1796271491460 });
    expect(j.entries.find((e) => e.idx === 192)).toMatchObject({ tag: "0192_photo_type_idempotency", when: 1796271492460 });
  });
});
