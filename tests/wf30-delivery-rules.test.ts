import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan WF-30 (Main's plan §7 row 25; Abraham's rules Dec 3, 2026, 1:39 PM ET): delivery rule types with no paid
 * map service, behind deliveryRulesOn (Off = today). Acceptance: a ZIP rule prices a ZIP exactly as set, and an address
 * outside every rule still gets no automatic price. Distance bands stay a locked placeholder (paid maps).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { deliveryQuote } from "@/lib/delivery-areas";
import { bookingDeliveryCents, quoteBooking } from "@/lib/order-pricing";
import * as R from "@/lib/delivery-rules";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const noMaps = (async () => {
  throw new Error("no map service may be called for a rule");
}) as unknown as typeof fetch;
// no saved map areas: the older town-name step decides, so nothing goes to the network
const base = { ...(SETTING_DEFAULTS as Record<string, unknown>), deliveryAreas: "", deliveryZoneList: "" } as never;
const withRules = (extra: Record<string, unknown>) => ({ ...(base as Record<string, unknown>), deliveryRulesOn: true, deliveryRules: "ZIP 10950: $12\nTown Harriman: $18.50", ...extra }) as never;

let laser = 0;
beforeAll(async () => {
  const [l] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 1, active: true }).returning();
  laser = (await db.insert(schema.products).values({ categoryId: l.id, name: "Laser Set", priceCents: 30000, quantity: 9, active: true }).returning())[0].id;
});

describe("WF-30 delivery rules (deliveryRulesOn)", () => {
  it("everything starts Off; the distance placeholder is locked", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.deliveryRulesOn, d.deliveryRulesOnly, d.deliveryRules, d.deliveryDistanceBandsOn]).toEqual([false, false, "", false]);
    expect(configDef("deliveryDistanceBandsOn")?.mode).toBe("locked");
    expect(R.distanceBandCents()).toBeNull();
  });

  it("Off (today): the rules are never read", async () => {
    const q = await deliveryQuote("1 Main St, Monroe, NY 10950", { ...(base as Record<string, unknown>), deliveryRules: "ZIP 10950: $12" } as never, noMaps);
    expect(q.ok && q.fixed).toBeFalsy();
  });

  it("a ZIP rule prices that ZIP exactly as set, without any map service", async () => {
    const q = await deliveryQuote("1 Main St, Monroe, NY 10950", withRules({}), noMaps);
    expect(q).toMatchObject({ ok: true, zone: "ZIP 10950", feeCents: 1200, source: "rule", fixed: true });
    const t = await deliveryQuote("7 Church St, Harriman, NY 10926", withRules({}), noMaps);
    expect(t).toMatchObject({ ok: true, zone: "Harriman", feeCents: 1850, fixed: true });
    // the rule is the whole charge, whatever the items (laser tag would be $20 by the item rules)
    expect(await bookingDeliveryCents([{ productId: laser, qty: 3 }], q as never, withRules({}), "2027-07-19", { offerNote: null, phone: null, rentalsCents: 90000 })).toBe(1200);
  });

  it("an address outside every rule gets no automatic price (rules only), or today's steps (the default)", async () => {
    const far = "5 State St, Albany, NY 12207";
    expect(await deliveryQuote(far, withRules({ deliveryRulesOnly: true }), noMaps)).toEqual({ ok: false, reason: "outside" });
    // default: today's steps; an unknown town is still outside every zone, never guessed
    expect((await deliveryQuote(far, withRules({}), noMaps)).ok).toBe(false);
    // a house number of 5 digits is not a ZIP
    expect(await deliveryQuote("10950 Main St, Albany, NY 12207", withRules({ deliveryRulesOnly: true }), noMaps)).toEqual({ ok: false, reason: "outside" });
  });

  it("the live total (website, New Booking and in-person sales) uses the rule price", async () => {
    await set("deliveryRulesOn", true);
    await set("deliveryRules", "ZIP 10950: $12");
    const q = await quoteBooking({ items: [{ productId: laser, qty: 1 }], eventDate: "2027-07-19", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" });
    expect(q.deliveryCents).toBe(1200);
    await set("deliveryRulesOn", false);
  });

  it("the rules check refuses distance rules and wrong lines; the first fitting rule wins", () => {
    expect(R.deliveryRulesProblem("ZIP 10950: $12\nTown Kiryas Joel: 10")).toBeNull();
    expect(R.deliveryRulesProblem("Distance 0-5 miles: $10")).toMatch(/paid map service/);
    expect(R.deliveryRulesProblem("ZIP 1095: $12")).toMatch(/5 digits/);
    expect(R.deliveryRulesProblem("ZIP 10950: twelve")).toMatch(/price/);
    expect(R.deliveryRulesProblem("10950 is $12")).toMatch(/ZIP or Town/);
    const rules = R.parseDeliveryRules("Town Kiryas Joel: $10\nZIP 10950: $12\nDistance 0-5 miles: $9");
    expect(rules.map((r) => r.label)).toEqual(["Kiryas Joel", "ZIP 10950"]);
    expect(R.ruleFor("3 Satmar Dr, Kiryas Joel, NY 10950", rules)?.cents).toBe(1000);
    expect(R.ruleFor("3 Main St, Monroe, NY 10950-1234", rules)?.cents).toBe(1200);
    expect(R.zipOf("3 Main St, Monroe, NY 10950, USA")).toBe("10950");
    expect(R.zipOf("12345 Main St, Monroe, NY")).toBeNull();
  });

  it("every channel takes its quote from deliveryQuote and its charge from bookingDeliveryCents", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toMatch(/deliveryQuote\(address, settings/); // the phone's quote
    expect(flow).toMatch(/bookingDeliveryCents\(/); // the phone's charge
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toMatch(/if \(q\.fixed\) return q\.feeCents;/);
  });
});
