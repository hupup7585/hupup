import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof (Dec 3, 2026), Complete Rental p7 §5.1-5.2 and p9 §7:
 *  CR-B43 alternatives are shown, never swapped in by themselves (existing; proof test);
 *  CR-B44 expired holds are ignored by availability and cleaned up by the job (existing; in-memory proof, the
 *         Postgres race version is tests/reserve.int.test.ts);
 *  CR-B59 delivery methods with their own fee and allowed items (deliveryMethodsOn, Off = today);
 *  CR-B60 coupon conditions (couponRulesOn, Off = today);
 *  CR-B62 sales tax by jurisdiction and by category in the total breakdown (read only).
 * Test data only, in memory; nothing is charged or sent.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS, clearSettingsCache, getSettings } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkBookable, nearestSize } from "@/lib/services/availability";
import { createOrderWithItems, releaseExpired } from "@/lib/services/orders";
import { ensurePriced, totalBreakdown } from "@/lib/services/pricing";
import { setDeliveryMethod, parseMethodRules, methodRulesRule, deliveryMethodCentsFor } from "@/lib/delivery-methods";
import { parseCoupons, findCoupon, checkCoupons } from "@/lib/coupons";
import { addDiscount } from "@/lib/order-discounts";
import { addService } from "@/lib/order-services";
import { splitCents } from "@/lib/total-breakdown";
import { taxOn } from "@/lib/pricing";

let small = 0;
let big = 0;
let slide = 0;
let n = 0;
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never);
  clearSettingsCache();
};
const next = (d: string, k = 1) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + k);
  return t.toISOString().slice(0, 10);
};
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function priced(productId: number, qty = 1) {
  n++;
  const r = await createOrderWithItems({ items: [{ productId, qty }], eventDate: `2028-01-${String(3 + n).padStart(2, "0")}`, channel: "POS", status: "PENDING_PAYMENT", customer: { name: "Pricing Proof", phone: `+1845556${String(1000 + n)}`, address: "12 Forest Road, Monroe, NY 10950" } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Proof Sized Castles", sortOrder: 1, active: true }).returning();
  small = (await db.insert(schema.products).values({ categoryId: c.id, name: "Small Proof Castle", priceCents: 10000, quantity: 1, active: true, sizeOrder: 1 }).returning())[0].id;
  big = (await db.insert(schema.products).values({ categoryId: c.id, name: "Big Proof Castle", priceCents: 20000, quantity: 1, active: true, sizeOrder: 2 }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Proof Slide", priceCents: 10000, quantity: 20, active: true }).returning())[0].id;
});

describe("CR-B43: alternatives are offered, never swapped in by themselves", () => {
  it("the last unit taken: the booking is refused as a whole, the next size is suggested, and no order gets another item", async () => {
    const day = "2027-12-07";
    expect((await createOrderWithItems({ items: [{ productId: small, qty: 1 }], eventDate: day, channel: "PHONE", status: "CONFIRMED" })).ok).toBe(true);
    const ordersBefore = (await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders))[0].n;
    const linesBefore = (await db.select({ n: sql<number>`count(*)::int` }).from(schema.orderItems))[0].n;
    const r = await createOrderWithItems({ items: [{ productId: small, qty: 1 }], eventDate: day, channel: "POS", status: "CONFIRMED" });
    expect(r).toMatchObject({ ok: false, reason: "unavailable" });
    const alt = await nearestSize({ id: small, quantity: 1, categoryId: (await db.select().from(schema.products).where(eq(schema.products.id, small)))[0].categoryId!, sizeOrder: 1 }, day, 1, await getSettings(), next(day));
    expect(alt?.id).toBe(big); // offered
    // nothing was booked or changed: no order, no line, the big castle still free
    expect((await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders))[0].n).toBe(ordersBefore);
    expect((await db.select({ n: sql<number>`count(*)::int` }).from(schema.orderItems))[0].n).toBe(linesBefore);
    expect(await checkBookable(big, 1, day, db, next(day))).toBe(1);
  });
});

describe("CR-B44: holds expire, availability ignores them at once, and the job cleans them up", () => {
  it("an expired cart hold does not count; the release job marks it Cancelled; a live hold counts", async () => {
    const day = "2027-12-14";
    const r = await createOrderWithItems({ items: [{ productId: small, qty: 1 }], eventDate: day, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    if (!r.ok) throw new Error("not held");
    expect(await checkBookable(small, 1, day, db, next(day))).toBe(0); // live hold counts
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.orders.id, r.orderId));
    expect(await checkBookable(small, 1, day, db, next(day))).toBe(1); // ignored at once, before any job runs
    expect(await releaseExpired()).toBeGreaterThanOrEqual(1);
    expect((await order(r.orderId)).status).toBe("CANCELLED");
  });
});

describe("CR-B59: delivery methods (deliveryMethodsOn, Off = today)", () => {
  it("the switch and the list", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).deliveryMethodsOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).deliveryMethodRules).toBe("");
    expect(configDef("deliveryMethodRules")?.mode).toBe("edit");
    expect(methodRulesRule("pickup: $0\nstaffed: $75 items 12, 13")).toBeNull();
    expect(methodRulesRule("drone: $5")).not.toBeNull();
    expect(parseMethodRules("staffed: $75.50 items 12, 13").rules).toEqual([{ method: "staffed", feeCents: 7550, items: [12, 13] }]);
  });
  it("Off: refused; the delivery price is today's", async () => {
    await set("deliveryMethodRules", "pickup: $0");
    const id = await priced(slide);
    expect((await setDeliveryMethod(id, "pickup", { userId: null, role: "owner" })).ok).toBe(false);
    expect(await deliveryMethodCentsFor(id)).toBeNull();
    expect((await order(id)).deliveryFeeCents).toBe(1500);
  });
  it("On: customer pickup charges its own fee instead of delivery; back to delivery gives today's price; logged", async () => {
    await set("deliveryMethodsOn", true);
    const id = await priced(slide, 2);
    expect((await setDeliveryMethod(id, "pickup", { userId: null, role: "secretary" })).ok).toBe(true);
    let o = await order(id);
    expect(o.deliveryFeeCents).toBe(0);
    expect(o.totalCents).toBe(20000 + taxOn(20000, "8.125"));
    expect((await setDeliveryMethod(id, "delivery", { userId: null, role: "secretary" })).ok).toBe(true);
    o = await order(id);
    expect(o.deliveryFeeCents).toBe(1500);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.delivery_method"));
    expect(log.length).toBe(2);
  });
  it("On: staffed service is the Owner's, only for its allowed items, and never after a payment", async () => {
    await set("deliveryMethodRules", `pickup: $0\nstaffed: $75 items ${big}`);
    const id = await priced(slide);
    expect((await setDeliveryMethod(id, "staffed", { userId: null, role: "secretary" })).message).toMatch(/Only the Owner/);
    expect((await setDeliveryMethod(id, "staffed", { userId: null, role: "owner" })).message).toMatch(/can't go by this method/);
    const ok = await priced(big);
    expect((await setDeliveryMethod(ok, "staffed", { userId: null, role: "owner" })).ok).toBe(true);
    expect((await order(ok)).deliveryFeeCents).toBe(7500);
    await db.update(schema.orders).set({ paidCents: 100 }).where(eq(schema.orders.id, ok));
    expect((await setDeliveryMethod(ok, "delivery", { userId: null, role: "owner" })).ok).toBe(false);
    await set("deliveryMethodsOn", false);
    await set("deliveryMethodRules", "");
  });
});

describe("CR-B60: coupon conditions (couponRulesOn, Off = today)", () => {
  // Consolidated with Main proof 3 (A170-A174) into one coupon-conditions module (src/lib/coupons.ts, one switch)
  const ctx = (o: Partial<{ rentalsCents: number; lines: { productId: number; qty: number }[]; customerPhone: string | null; usedInAll: number }> = {}) => ({ rentalsCents: 30000, lines: [{ productId: 12, qty: 3 }], customerPhone: "+18455550101", usedInAll: 0, usedByCustomer: 0, ...o });
  it("today's lines read as before; conditions are read after the amount", () => {
    expect(parseCoupons("SUMMER10 = 10%\nWELCOME = $25 until 2027-08-31").coupons).toEqual([
      { code: "SUMMER10", type: "percent", value: "10", until: null },
      { code: "WELCOME", type: "amount", value: "25", until: "2027-08-31" },
    ]);
    const c = parseCoupons("SPRING = $10 per unit items 12 from 2027-04-01 until 2027-05-31 min $100 uses 20 only 8455550101").coupons[0];
    expect(c).toMatchObject({ code: "SPRING", until: "2027-05-31", rules: { perUnit: true, items: ["#12"], from: "2027-04-01", minCents: 10000, uses: 20, only: ["8455550101"] } });
    expect(checkCoupons("BAD = 10% per unit")).toMatch(/dollar amount/);
    expect(checkCoupons("BAD = $5 sometimes")).not.toBeNull();
  });
  it("Off: a coupon with conditions is refused; one without works as today", () => {
    const s = { couponsOn: true, couponCodes: "PLAIN = $5\nCOND = $5 min $100" };
    expect(findCoupon(s, "plain", "2027-05-01", ctx()).ok).toBe(true);
    expect(findCoupon(s, "cond", "2027-05-01", ctx())).toMatchObject({ ok: false });
  });
  it("On: each condition is checked; per unit takes the amount off each eligible unit", () => {
    const s = { couponsOn: true, couponRulesOn: true, couponCodes: "SPRING = $10 per unit items 12 from 2027-04-01 min $100 uses 2 only 8455550101" };
    expect(findCoupon(s, "SPRING", "2027-05-01", ctx())).toMatchObject({ ok: true, coupon: { value: "30.00" } });
    expect(findCoupon(s, "SPRING", "2027-03-01", ctx())).toMatchObject({ ok: false, message: expect.stringMatching(/starts on/) });
    expect(findCoupon(s, "SPRING", "2027-05-01", ctx({ rentalsCents: 5000 }))).toMatchObject({ ok: false, message: expect.stringMatching(/at least \$100/) });
    expect(findCoupon(s, "SPRING", "2027-05-01", ctx({ usedInAll: 2 }))).toMatchObject({ ok: false, message: expect.stringMatching(/its limit/) });
    expect(findCoupon(s, "SPRING", "2027-05-01", ctx({ customerPhone: "+18455559999" }))).toMatchObject({ ok: false, message: expect.stringMatching(/certain customers/) });
    expect(findCoupon(s, "SPRING", "2027-05-01", ctx({ lines: [{ productId: 99, qty: 1 }] }))).toMatchObject({ ok: false, message: expect.stringMatching(/certain items/) });
  });
  it("On, on a real order: the uses limit counts orders that used the code", async () => {
    await set("couponsOn", true);
    await set("couponRulesOn", true);
    await set("couponCodes", "ONCE = $10 uses 1");
    const a = await priced(slide);
    const b = await priced(slide);
    expect((await addDiscount(a, { type: "amount", value: "0", coupon: "ONCE" } as never, null)).cents).toBe(1000);
    await expect(addDiscount(b, { type: "amount", value: "0", coupon: "ONCE" } as never, null)).rejects.toThrow(/its limit/);
    await set("couponRulesOn", false);
    await set("couponsOn", false);
  });
});

describe("CR-B62: sales tax by jurisdiction and by category", () => {
  it("splits whole cents in proportion and always adds up", () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitCents(0, [5, 5])).toEqual([0, 0]);
    expect(splitCents(7, [0, 0])).toEqual([0, 0]);
  });
  it("an order with rentals, delivery and a service: by the delivery zone and its rate, and by what is taxed, to the cent", async () => {
    const id = await priced(slide, 3);
    await addService(id, { name: "Setup", amount: "40.00" }, null);
    const b = (await totalBreakdown(db as never, id))!;
    expect(b.taxByJurisdiction).toEqual([{ label: "Monroe", percent: b.taxPercent, cents: b.taxCents }]);
    expect(b.taxByCategory.map((c) => c.label)).toEqual(["Rentals", "Delivery", "Services"]);
    expect(b.taxByCategory.reduce((x, c) => x + c.cents, 0)).toBe(b.taxCents);
    expect(b.taxByCategory.find((c) => c.label === "Rentals")!.taxableCents).toBe(30000);
    expect(b.taxByCategory.find((c) => c.label === "Delivery")!.taxableCents).toBe(1500);
    expect(b.taxByCategory.find((c) => c.label === "Services")!.taxableCents).toBe(4000);
  });
  it("a tax exempt order: one line, no rate, no tax", async () => {
    const id = await priced(slide);
    await db.update(schema.orders).set({ taxExempt: true, taxCents: 0 }).where(eq(schema.orders.id, id));
    const b = (await totalBreakdown(db as never, id))!;
    expect(b.taxByJurisdiction).toEqual([{ label: "Tax Exempt", percent: null, cents: 0 }]);
    expect(b.taxByCategory.every((c) => c.cents === 0 && c.taxableCents === 0)).toBe(true);
  });
});
