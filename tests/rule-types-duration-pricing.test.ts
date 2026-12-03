import { describe, expect, it, vi } from "vitest";

/* Main plan row 24, WF-28 (Abraham approved Dec 3, 2026, 1:39 PM ET): day and season prices on items behind the Owner's
   switch durationPricingOn, Off by default = today's prices. With it on, a rule changes only the bookings it targets;
   laser tag and paddle boats keep their own rules; a rule never stacks when an order is priced again. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems, recalcSubtotal } from "@/lib/orders";
import { quoteBooking } from "@/lib/order-pricing";
import { holidayWeek } from "@/lib/holiday-rentals";
import { lineRuleNotes, lineRuleTargets, parseDurationRules } from "@/lib/rule-types/line-prices";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
let n = 0;
async function item(price: number, cat = "Bounce Houses") {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `${cat} D${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Dur Item ${n}`, priceCents: price, quantity: 5, active: true }).returning();
  return p;
}
async function book(productId: number, day: string) {
  const r = await createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.orderId;
}
const sub = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].subtotalCents;
const SUNDAY = "2031-06-01";
const MONDAY = "2031-06-02";

describe("WF-28 day and season prices: the Owner's list", () => {
  it("reads weekdays, holiday weeks, date ranges and item lines; problems name the line", () => {
    const { rules, problem } = parseDurationRules("Sunday = 110%\nChol Hamoed = 120%\n2031-12-20 to 2032-01-05 = 90%\nCastle: Sunday = $160");
    expect(problem).toBeNull();
    expect(rules.map((r) => [r.item, r.when.kind])).toEqual([[null, "weekday"], [null, "holiday"], [null, "dates"], ["Castle", "weekday"]]);
    expect(parseDurationRules("Sunday = $160").problem).toMatch(/^Line 1: a dollar price needs the item's name/);
    expect(parseDurationRules("Sunday = 110%\nSomeday = 5%").problem).toMatch(/^Line 2:/);
    expect(parseDurationRules("2031-02-30 to 2031-03-01 = 90%").problem).toMatch(/not a real date/);
    expect(parseDurationRules("Sunday = 0%").problem).toMatch(/more than 0/);
  });
  it("targets only matching lines; laser tag and paddle boats never; an item line wins over a general line", () => {
    const s = { durationPricingOn: true, durationPriceRules: "Sunday = 110%\nCastle: Sunday = $160" };
    const ls = [
      { key: 1, productId: 1, name: "Castle", category: "Bounce", qty: 1, unitPriceCents: 15000 },
      { key: 2, productId: 2, name: "Slide", category: "Bounce", qty: 1, unitPriceCents: 20000 },
      { key: 3, productId: 3, name: "Maze", category: "Laser Tag", qty: 1, unitPriceCents: 30000 },
      { key: 4, productId: 4, name: "Boat", category: "Paddle Boats", qty: 2, unitPriceCents: 6000 },
    ];
    const t = lineRuleTargets(ls, { eventDate: SUNDAY, phone: null }, s, () => null);
    expect([...t.entries()].map(([k, v]) => [k, v.cents])).toEqual([[1, 16000], [2, 22000]]);
    expect(lineRuleTargets(ls, { eventDate: MONDAY, phone: null }, s, () => null).size).toBe(0);
    expect(lineRuleTargets(ls, { eventDate: SUNDAY, phone: null }, { ...s, durationPricingOn: false }, () => null).size).toBe(0);
  });
  it("a Chanukah week rule uses the Jewish calendar", () => {
    const day = Array.from({ length: 31 }, (_, i) => `2031-12-${String(i + 1).padStart(2, "0")}`).find((d) => holidayWeek(d) === "chanukah")!;
    expect(day).toBeTruthy();
    const ls = [{ key: 1, productId: 1, name: "Castle", category: "Bounce", qty: 1, unitPriceCents: 10000 }];
    expect(lineRuleTargets(ls, { eventDate: day, phone: null }, { durationPricingOn: true, durationPriceRules: "Chanukah = 125%" }, holidayWeek).get(1)?.cents).toBe(12500);
  });
  it("the switch starts Off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).durationPricingOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).durationPriceRules).toBe("");
  });
});

describe("WF-28 on saved orders and the live total", () => {
  it("Off (default, rules typed in): today's price; On: only the Sunday booking changes; priced again it never stacks; Off again: back", async () => {
    const p = await item(15000);
    await set("durationPriceRules", "Sunday = 110%");
    const offSun = await book(p.id, SUNDAY);
    expect(await sub(offSun)).toBe(15000);
    await set("durationPricingOn", true);
    const sun = await book(p.id, SUNDAY);
    const mon = await book(p.id, MONDAY);
    expect(await sub(sun)).toBe(16500);
    expect(await sub(mon)).toBe(15000);
    await recalcSubtotal(db as never, sun);
    await recalcSubtotal(db as never, sun);
    expect(await sub(sun)).toBe(16500);
    expect((await lineRuleNotes(db as never, sun))[0]).toMatchObject({ base: 15000, set: 16500, why: "Day and season price: Sunday = 110%" });
    const q = await quoteBooking({ items: [{ productId: p.id, qty: 2 }], eventDate: SUNDAY, thuSun: false, phone: null, address: null });
    expect(q.itemsCents).toBe(33000);
    await set("durationPricingOn", false);
    await recalcSubtotal(db as never, sun);
    expect(await sub(sun)).toBe(15000);
    expect(await lineRuleNotes(db as never, sun)).toEqual([]);
    expect((await quoteBooking({ items: [{ productId: p.id, qty: 2 }], eventDate: SUNDAY, thuSun: false, phone: null, address: null })).itemsCents).toBe(30000);
  });
});
