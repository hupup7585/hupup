import { describe, expect, it, vi } from "vitest";

/* Main plan row 24, WF-29 (Abraham approved Dec 3, 2026, 1:39 PM ET): a customer's own item prices behind the Owner's
   switch customerPriceListsOn, Off by default = everyone pays the Catalog price. On: only that customer's bookings of
   that item change; a customer's own price wins over a day and season price; never laser tag or paddle boats. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems, refreshOrderTotals } from "@/lib/orders";
import { quoteBooking } from "@/lib/order-pricing";
import { lineRuleTargets, parseCustomerPrices } from "@/lib/rule-types/line-prices";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const SUNDAY = "2031-06-01";
const VIP = "+18455551234";
const OTHER = "+18455559999";

async function item(name: string, price: number, cat = "Bounce Houses") {
  const [c] = await db.insert(schema.categories).values({ name: `${cat} ${name}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name, priceCents: price, quantity: 9, active: true }).returning();
  return p;
}
/** New Booking's path: create, then price again with the customer on the order (pos/actions.ts). */
async function book(productId: number, phone: string, day = SUNDAY) {
  const r = await createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT", customer: { name: "Test", phone } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  await refreshOrderTotals(r.orderId);
  return (await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)))[0].subtotalCents;
}

describe("WF-29 customer price lists: the Owner's list", () => {
  it("reads phone, item and price; problems name the line", () => {
    const { prices, problem } = parseCustomerPrices("(845) 555-1234: Castle = $150\n845-555-1234: #12 = 90%");
    expect(problem).toBeNull();
    expect(prices.map((p) => [p.phone, p.item, p.price])).toEqual([[VIP, "Castle", { kind: "dollars", cents: 15000 }], [VIP, "#12", { kind: "percent", value: 90 }]]);
    expect(parseCustomerPrices("Castle = $150").problem).toMatch(/^Line 1:/);
    expect(parseCustomerPrices("(845) 555-1234: Castle = $150\n(845) 555-1234: castle = $140").problem).toMatch(/^Line 2: this customer and item are listed twice/);
  });
  it("a customer's own price wins over a day and season price; other customers and laser tag are not changed", () => {
    const s = { customerPriceListsOn: true, customerPriceList: "(845) 555-1234: Castle = $150\n(845) 555-1234: Maze = $1", durationPricingOn: true, durationPriceRules: "Sunday = 110%" };
    const ls = [
      { key: 1, productId: 1, name: "Castle", category: "Bounce", qty: 1, unitPriceCents: 20000 },
      { key: 2, productId: 2, name: "Maze", category: "Laser Tag", qty: 1, unitPriceCents: 30000 },
    ];
    expect([...lineRuleTargets(ls, { eventDate: SUNDAY, phone: VIP }, s, () => null)].map(([k, v]) => [k, v.cents])).toEqual([[1, 15000]]);
    expect([...lineRuleTargets(ls, { eventDate: SUNDAY, phone: OTHER }, s, () => null)].map(([k, v]) => [k, v.cents])).toEqual([[1, 22000]]);
  });
  it("the switch starts Off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).customerPriceListsOn).toBe(false);
  });
});

describe("WF-29 on New Booking orders and the live total", () => {
  it("Off (default): Catalog price for everyone; On: only that customer and item", async () => {
    const castle = await item("Castle CPL", 20000);
    const slide = await item("Slide CPL", 18000);
    await set("customerPriceList", "(845) 555-1234: Castle CPL = $150");
    expect(await book(castle.id, VIP)).toBe(20000);
    await set("customerPriceListsOn", true);
    expect(await book(castle.id, VIP)).toBe(15000);
    expect(await book(castle.id, OTHER)).toBe(20000);
    expect(await book(slide.id, VIP)).toBe(18000);
    expect((await quoteBooking({ items: [{ productId: castle.id, qty: 1 }], eventDate: SUNDAY, thuSun: false, phone: VIP, address: null })).itemsCents).toBe(15000);
    expect((await quoteBooking({ items: [{ productId: castle.id, qty: 1 }], eventDate: SUNDAY, thuSun: false, phone: OTHER, address: null })).itemsCents).toBe(20000);
    await set("customerPriceListsOn", false);
  });
});
