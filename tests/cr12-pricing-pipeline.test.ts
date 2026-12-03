import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan CR-12 (Complete Rental p9 §7.1, plan item 15, Dec 3, 2026): one pricing pipeline in the document's order.
 * Acceptance: "One order with every step (item, override, service, delivery, fee, discount, tax, deposit): each step's
 * amount matches a hand calculation. Switch OFF: today's totals to the cent."
 * Switch pricingOrderSpec71, Off by default.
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { taxOn } from "@/lib/pricing";
import { comparePricingOrders, pipelineInputFor, priceSpec71, priceToday, type PipeInput } from "@/lib/price-pipeline";
import { createOrderWithItems, refreshOrderTotals } from "@/lib/orders";
import { ensurePriced, quoteBooking } from "@/lib/order-pricing";
import { addService } from "@/lib/order-services";
import { addDiscount } from "@/lib/order-discounts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const PCT = "8.125";

/** Real-shaped orders (the kinds of orders the business takes, with today's prices). */
const base = (over: Partial<PipeInput>): PipeInput => ({ lines: [{ label: "Castle", qty: 1, unitCents: 20000 }, { label: "Slide", qty: 2, unitCents: 12345 }], offerCents: 0, handPriceCents: null, services: [], deliveryCents: 1500, deliveryTaxed: true, discounts: [], untaxedCents: 0, taxPercent: PCT, ...over });
export const REAL_SHAPED: Record<string, PipeInput> = {
  "two items, delivery and tax": base({}),
  "Kiryas Joel delivery $10": base({ deliveryCents: 1000 }),
  "fourth Sunday free item (offer $123.45 off)": base({ offerCents: 12345, offerNote: "4th Sunday free" }),
  "customer discount 10% off the rentals": base({ offerCents: 4469, offerNote: "Customer discount: 10% off" }),
  "Thursday to Sunday (offer adds $100)": base({ offerCents: -10000, offerNote: "Thursday to Sunday" }),
  "price by hand $300": base({ handPriceCents: 30000 }),
  "laser maze, add-on pack and every third pack half": base({ lines: [{ label: "Laser maze", qty: 1, unitCents: 35000 }, { label: "6-pack", qty: 1, unitCents: 7500 }, { label: "6-pack", qty: 1, unitCents: 3750 }], deliveryCents: 2000 }),
  "7 paddle boats (2 at $60, 5 at $45)": base({ lines: [{ label: "Paddle boat", qty: 2, unitCents: 6000 }, { label: "Paddle boat", qty: 5, unitCents: 4500 }] }),
  "second day of a booking (no delivery)": base({ deliveryCents: 0 }),
  "tax exempt school": base({ taxPercent: "0" }),
  "setup service taxed and a tip not taxed": base({ services: [{ name: "Setup", cents: 4000, taxable: true }, { name: "Late pickup", cents: 2500, taxable: false }] }),
  "staff discount $20 on the order": base({ discounts: [{ type: "amount", amountCents: 2000, afterDelivery: false }] }),
  "staff discount 10% on the order, before delivery": base({ discounts: [{ type: "percent", percent: 10, afterDelivery: false }] }),
  "staff discount 10% on the order, after delivery": base({ discounts: [{ type: "percent", percent: 10, afterDelivery: true }] }),
  "staff discount 50% on one line": base({ discounts: [{ type: "percent", percent: 50, lineBaseCents: 20000, afterDelivery: false }] }),
  "staff discount 100% on the order, before delivery": base({ discounts: [{ type: "percent", percent: 100, afterDelivery: false }] }),
  "service, then 15% discount before delivery": base({ services: [{ name: "Setup", cents: 4000, taxable: true }], discounts: [{ type: "percent", percent: 15, afterDelivery: false }] }),
  "paid discount kept at its amount": base({ discounts: [{ type: "percent", percent: 10, afterDelivery: false, lockedCents: 4469 }] }),
  "untaxed item with a taxed service": base({ untaxedCents: 12345, services: [{ name: "Setup", cents: 3333, taxable: true }] }),
  "untaxed item with a $1.18 taxed service": base({ untaxedCents: 12345, services: [{ name: "Extra stake", cents: 118, taxable: true }] }),
  "delivery untaxed with a taxed service": base({ deliveryTaxed: false, deliveryCents: 1500, services: [{ name: "Setup", cents: 3333, taxable: true }] }),
  "delivery untaxed with a $1.04 taxed service": base({ deliveryTaxed: false, deliveryCents: 1500, services: [{ name: "Extra stake", cents: 104, taxable: true }] }),
  "delivery untaxed, no services": base({ deliveryTaxed: false }),
};

describe("CR-12 the switch", () => {
  it("pricingOrderSpec71 is Off by default and listed in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).pricingOrderSpec71).toBe(false);
    expect(configDef("pricingOrderSpec71")).toBeTruthy();
  });
});

describe("CR-12 one order with every step: each step matches a hand calculation", () => {
  // items 2 × $100 + 1 × $50 = $250; price by hand $230; Setup $40 (taxed); delivery $15; sandbag fee $10 (taxed);
  // 10% off the order, then $5 off; 8.125% sales tax once; deposit 50%; $100 paid
  const input: PipeInput = {
    lines: [{ label: "Castle", qty: 2, unitCents: 10000 }, { label: "Slide", qty: 1, unitCents: 5000 }],
    offerCents: 0,
    handPriceCents: 23000,
    services: [{ name: "Setup", cents: 4000, taxable: true }],
    deliveryCents: 1500,
    deliveryTaxed: true,
    fees: [{ name: "Sandbags", cents: 1000, taxable: true }],
    discounts: [{ type: "percent", percent: 10, afterDelivery: false }, { type: "amount", amountCents: 500, afterDelivery: false }],
    untaxedCents: 0,
    taxPercent: PCT,
    deposit: { kind: "percent", value: 50 },
    paidCents: 10000,
  };
  const r = priceSpec71(input);
  const step = (s: string) => r.steps.filter((x) => x.step === s);

  it("follows the document's order: item, override, service, delivery, fee, discount, tax, deposit", () => {
    const order = r.steps.map((s) => s.step).filter((s, i, a) => a.indexOf(s) === i);
    expect(order).toEqual(["items", "override", "services", "delivery", "fees", "discount", "tax", "total", "deposit", "paid", "balance"]);
  });

  it("every step is non-zero and matches the hand calculation", () => {
    expect(step("items")[0]).toMatchObject({ amountCents: 25000, runningCents: 25000 });
    expect(step("override")[0]).toMatchObject({ amountCents: -2000, runningCents: 23000 });
    expect(step("services")[0]).toMatchObject({ amountCents: 4000, runningCents: 27000 });
    expect(step("delivery")[0]).toMatchObject({ amountCents: 1500, runningCents: 28500 });
    expect(step("fees")[0]).toMatchObject({ amountCents: 1000, runningCents: 29500 });
    // 10% of everything before discounts ($295.00) = $29.50, then $5.00
    expect(step("discount").map((s) => s.amountCents)).toEqual([-2950, -500]);
    expect(step("discount")[1].runningCents).toBe(26050);
    // 8.125% of $260.50 = $21.165625 → $21.17
    expect(26050 * 0.08125).toBeCloseTo(2116.5625, 4);
    expect(step("tax")[0]).toMatchObject({ amountCents: 2117, runningCents: 28167 });
    expect(r.totalCents).toBe(28167);
    expect(r.taxableCents).toBe(26050);
    // deposit 50% of $281.67 = $140.835 → $140.84
    expect(r.depositCents).toBe(14084);
    expect(r.paidCents).toBe(10000);
    expect(r.balanceCents).toBe(18167);
    for (const s of ["items", "override", "services", "delivery", "fees", "discount", "tax", "deposit"]) expect(step(s).every((x) => x.amountCents !== 0), s).toBe(true);
  });

  it("today's order on the same order (for comparison): the 10% does not count the delivery and the tax is added in two parts", () => {
    const t = priceToday(input);
    // 10% of rentals + services + fees ($280.00) = $28.00, then $5.00
    expect(t.discountLines).toEqual([2800, 500]);
    expect(t.taxCents).toBe(taxOn(23000 + 1500, PCT) + (taxOn(23000 + 1500 + 5000 - 3300, PCT) - taxOn(23000 + 1500, PCT)));
    expect(t.totalCents).toBe(28329);
    expect(r.totalCents - t.totalCents).toBe(-162);
  });
});

describe("CR-12 real-shaped orders: where the document's order gives a different total than today", () => {
  const rows = Object.entries(REAL_SHAPED).map(([name, i]) => {
    const t = priceToday(i);
    const s = priceSpec71(i);
    return { name, today: t.totalCents, spec71: s.totalCents, diff: s.totalCents - t.totalCents };
  });

  it("lists every order whose total differs (the findings for Abraham)", () => {
    const differ = rows.filter((r) => r.diff !== 0);
    // printed so the list can be read in the test output
    console.log("CR-12 ON vs OFF:\n" + rows.map((r) => `${r.diff ? "DIFFERENT" : "same     "} ${r.name}: today ${r.today}, document ${r.spec71}, ${r.diff >= 0 ? "+" : ""}${r.diff}`).join("\n"));
    expect(differ.map((r) => r.name)).toEqual([
      "staff discount 10% on the order, before delivery",
      "staff discount 100% on the order, before delivery",
      "service, then 15% discount before delivery",
      "untaxed item with a $1.18 taxed service",
      "delivery untaxed with a $1.04 taxed service",
    ]);
    expect(Object.fromEntries(differ.map((r) => [r.name, r.diff]))).toEqual({
      "staff discount 10% on the order, before delivery": -162,
      "staff discount 100% on the order, before delivery": -1622,
      "service, then 15% discount before delivery": -243,
      "untaxed item with a $1.18 taxed service": -1,
      "delivery untaxed with a $1.04 taxed service": 1,
    });
  });

  it("every other order is the same to the cent", () => {
    for (const r of rows.filter((x) => !x.name.includes("before delivery") && !x.name.includes("taxed service") )) expect(r.spec71, r.name).toBe(r.today);
  });

  it("never below $0 and the parts add up on every order", () => {
    for (const [name, i] of Object.entries(REAL_SHAPED)) {
      for (const r of [priceToday(i), priceSpec71(i)]) {
        expect(r.totalCents, name).toBeGreaterThanOrEqual(0);
        expect(r.rentalsCents + r.servicesCents + r.feesCents + r.deliveryCents - r.discountsCents + r.taxCents, `${name} ${r.order}`).toBe(r.totalCents);
      }
    }
  });
});

describe("CR-12 on real orders in the database", () => {
  let castle = 0;
  let slide = 0;
  let n = 0;
  beforeAll(async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Pipeline Castles", sortOrder: 1 }).returning();
    castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Pipeline Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
    slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Pipeline Slide", priceCents: 12345, quantity: 20, active: true }).returning())[0].id;
  });
  const stored = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
  async function booking() {
    n++;
    const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }, { productId: slide, qty: 2 }], eventDate: `2027-08-${String(10 + n).padStart(2, "0")}`, channel: "POS", status: "PENDING_PAYMENT", customer: { name: "Pipeline Customer", phone: `+1845555${String(7000 + n)}`, address: "12 Forest Road, Monroe, NY 10950" } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await ensurePriced(r.orderId)).toBe(true);
    return r.orderId;
  }

  it("Switch OFF: today's totals to the cent (the stored totals are today's arithmetic, priceToday)", async () => {
    await saveSetting("pricingOrderSpec71" as never, false as never);
    const plain = await booking();
    const o1 = await stored(plain);
    // $446.90 rentals + $15 delivery + 8.125% tax
    expect(o1.subtotalCents).toBe(44690);
    expect(o1.deliveryFeeCents).toBe(1500);
    expect(o1.taxCents).toBe(taxOn(44690 + 1500, PCT));
    expect(o1.totalCents).toBe(44690 + 1500 + taxOn(44690 + 1500, PCT));
    const withAll = await booking();
    await addService(withAll, { name: "Setup", amount: "40.00" }, null);
    await addDiscount(withAll, { type: "percent", value: "10" }, null);
    await addDiscount(withAll, { type: "amount", value: "5" }, null);
    await refreshOrderTotals(withAll);
    const o2 = await stored(withAll);
    const cmp = (await comparePricingOrders(db as never, withAll))!;
    expect(o2.totalCents).toBe(cmp.today.totalCents);
    expect(o2.taxCents).toBe(cmp.today.taxCents);
    // 10% of rentals + Setup ($486.90) = $48.69 (today: before delivery)
    expect(cmp.today.discountLines).toEqual([4869, 500]);
    const svc = await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, withAll));
    expect(svc.filter((s) => s.amountCents < 0).map((s) => -s.amountCents)).toEqual([4869, 500]);
    expect(cmp.differenceCents).not.toBe(0); // this order is one of the findings
    for (const id of [plain]) {
      const c = (await comparePricingOrders(db as never, id))!;
      expect((await stored(id)).totalCents).toBe(c.today.totalCents);
      expect(c.differenceCents).toBe(0);
    }
  });

  it("Switch ON: every recalculation follows the document's order (the 10% counts the delivery too, one sales tax)", async () => {
    await saveSetting("pricingOrderSpec71" as never, true as never);
    try {
      const id = await booking();
      await addService(id, { name: "Setup", amount: "40.00" }, null);
      await addDiscount(id, { type: "percent", value: "10" }, null);
      await addDiscount(id, { type: "amount", value: "5" }, null);
      await refreshOrderTotals(id);
      const o = await stored(id);
      const input = (await pipelineInputFor(db as never, id))!.input;
      const want = priceSpec71(input);
      // 10% of rentals + Setup + delivery ($501.90) = $50.19
      expect(want.discountLines).toEqual([5019, 500]);
      const svc = await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id));
      expect(svc.filter((s) => s.amountCents < 0).map((s) => -s.amountCents)).toEqual([5019, 500]);
      const taxable = 44690 + 4000 + 1500 - 5019 - 500;
      expect(want.taxCents).toBe(taxOn(taxable, PCT));
      expect(o.taxCents).toBe(want.taxCents);
      expect(o.totalCents).toBe(44690 + 4000 + 1500 - 5519 + taxOn(taxable, PCT));
      // a plain order (no discounts) is the same both ways
      const plain = await booking();
      const c = (await comparePricingOrders(db as never, plain))!;
      expect(c.differenceCents).toBe(0);
      expect((await stored(plain)).totalCents).toBe(c.spec71.totalCents);
      // the live quote (New Booking, the website) is the same both ways for a quote (no services or discounts yet)
      const q1 = await quoteBooking({ items: [{ productId: castle, qty: 1 }, { productId: slide, qty: 2 }], eventDate: "2027-09-01", thuSun: false, phone: null, address: "12 Forest Road, Monroe, NY 10950" });
      await saveSetting("pricingOrderSpec71" as never, false as never);
      const q0 = await quoteBooking({ items: [{ productId: castle, qty: 1 }, { productId: slide, qty: 2 }], eventDate: "2027-09-01", thuSun: false, phone: null, address: "12 Forest Road, Monroe, NY 10950" });
      expect(q1.totalCents).toBe(q0.totalCents);
      expect(q1.taxCents).toBe(q0.taxCents);
    } finally {
      await saveSetting("pricingOrderSpec71" as never, false as never);
    }
  });

  it("Off again: a recalculation goes back to today's order", async () => {
    const id = await booking();
    await saveSetting("pricingOrderSpec71" as never, true as never);
    await addDiscount(id, { type: "percent", value: "10" }, null);
    const on = await stored(id);
    await saveSetting("pricingOrderSpec71" as never, false as never);
    await refreshOrderTotals(id);
    const off = await stored(id);
    const c = (await comparePricingOrders(db as never, id))!;
    expect(off.totalCents).toBe(c.today.totalCents);
    expect(on.totalCents).toBe(c.spec71.totalCents);
    expect(on.totalCents).toBeLessThan(off.totalCents!);
  });
});
