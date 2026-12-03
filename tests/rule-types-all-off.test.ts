import { describe, expect, it, vi } from "vitest";

/* Main plan row 24 acceptance (Abraham approved Dec 3, 2026, 1:39 PM ET: today's behavior stays the default): with every
   rule type's list filled in but every switch Off (the default), phone, website, New Booking and POS-shaped orders are
   priced exactly as today, to the cent, and no line, fee, waiver or rule record is added. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems, refreshOrderTotals, reserveItem } from "@/lib/orders";
import { quoteBooking } from "@/lib/order-pricing";
import { onlineBookingQuote } from "@/lib/online-booking";
import { minOrderProblem } from "@/lib/order-thresholds";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const SUNDAY = "2031-06-01";
const PHONE = "+18455551234";
const SWITCHES = ["durationPricingOn", "customerPriceListsOn", "couponsOn", "minOrderOn", "damageWaiverOn", "autoFeesOn"];

async function setup() {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  const [a] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 20, active: true }).returning();
  const [b] = await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 22550, quantity: 20, active: true }).returning();
  // every rule type's list filled in, every switch left at its default (Off)
  await set("durationPriceRules", "Sunday = 150%\nCastle: Sunday = $99");
  await set("customerPriceList", "(845) 555-1234: Castle = $10");
  await set("couponCodes", "SAVE10 = 10%");
  await set("minOrderDollars", "1000");
  await set("damageWaiverPercent", "10");
  await set("damageWaiverLineName", "Damage Waiver");
  await set("addedFees", JSON.stringify([{ id: "e", name: "Every Order Fee", on: true, amountCents: 700, when: "every_order", taxed: true }]));
  return { a, b };
}
const TODAY = 15000 * 2 + 22550; // the Catalog prices, as today
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const extras = async (id: number) => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id))).length;

describe("all rule types Off = today's totals", () => {
  it("every switch starts Off", () => {
    for (const k of SWITCHES) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(false);
  });
  it("phone, website, New Booking and POS-shaped orders", async () => {
    const { a, b } = await setup();
    const items = [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }];

    // phone: the cart is held item by item, then priced again (flow.ts)
    const p1 = await reserveItem({ productId: a.id, qty: 2, eventDate: SUNDAY, channel: "PHONE" });
    if (!p1.ok) throw new Error(JSON.stringify(p1));
    const p2 = await reserveItem({ orderId: p1.orderId, productId: b.id, qty: 1, eventDate: SUNDAY, channel: "PHONE" });
    if (!p2.ok) throw new Error(JSON.stringify(p2));
    const [cu] = await db.insert(schema.customers).values({ name: "Caller", phone: PHONE }).returning();
    await db.update(schema.orders).set({ customerId: cu.id }).where(eq(schema.orders.id, p1.orderId));
    await refreshOrderTotals(p1.orderId);
    expect((await row(p1.orderId)).subtotalCents).toBe(TODAY);

    // website: the quote (online-booking.ts), and a website order
    const web = await onlineBookingQuote({ date: SUNDAY, items: { [a.id]: 2, [b.id]: 1 }, address: "", phone: "(845) 555-1234" });
    expect(web.quote?.itemsCents).toBe(TODAY);
    expect(web.quote?.subtotalCents).toBe(TODAY);
    const w = await reserveItem({ productId: a.id, qty: 2, eventDate: SUNDAY, channel: "WEB" });
    if (!w.ok) throw new Error(JSON.stringify(w));
    expect((await row(w.orderId)).subtotalCents).toBe(30000);

    // New Booking: the live total and the saved order
    const live = await quoteBooking({ items, eventDate: SUNDAY, thuSun: false, phone: PHONE, address: null });
    expect([live.itemsCents, live.subtotalCents]).toEqual([TODAY, TODAY]);
    expect(minOrderProblem((await import("@/lib/settings")).SETTING_DEFAULTS as never, live.itemsCents)).toBeNull();
    const nb = await createOrderWithItems({ items, eventDate: SUNDAY, channel: "POS", status: "PENDING_PAYMENT", customer: { name: "Walk In", phone: PHONE } });
    if (!nb.ok) throw new Error(JSON.stringify(nb));
    await refreshOrderTotals(nb.orderId);
    expect((await row(nb.orderId)).subtotalCents).toBe(TODAY);
    expect((await row(nb.orderId)).servicesCents).toBe(0);
    expect(await extras(nb.orderId)).toBe(0);

    // POS-shaped: paid at the counter, no customer phone
    const pos = await createOrderWithItems({ items, eventDate: SUNDAY, channel: "POS", status: "CONFIRMED", paymentMethod: "cash", paidCents: 0 });
    if (!pos.ok) throw new Error(JSON.stringify(pos));
    expect((await row(pos.orderId)).subtotalCents).toBe(TODAY);
    expect(await extras(pos.orderId)).toBe(0);

    // the line prices are the Catalog prices, and no rule record was written for any order
    const lines = await db.select().from(schema.orderItems);
    expect(lines.every((l) => l.unitPriceCents === (l.productId === a.id ? 15000 : 22550))).toBe(true);
    expect(await db.select().from(schema.appSettings).where(like(schema.appSettings.key, "rule_prices:%"))).toEqual([]);
  });
});
