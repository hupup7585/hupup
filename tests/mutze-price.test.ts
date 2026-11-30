import { beforeAll, describe, expect, it, vi } from "vitest";

/* Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM) and the phone's regular-weeks switch (10:40 PM). */
const h = vi.hoisted(() => ({ redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }),
  requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    h.redirects.push(u);
    throw new Error("NEXT_REDIRECT");
  },
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { kinds } from "@/lib/jewish-calendar";
import { isMutzeAlone, mutzeAdjustment, mutzeLabel, mutzePeriod, mutzeUnitCents, parseMutzeRule, phoneMutzeRegularWeek, ruleFromForm } from "@/lib/mutze-price";
import { bestOfferFor } from "@/lib/offers";
import { discountLabel, payBreakdown } from "@/lib/pay-breakdown";

const REGULAR = "2027-01-16"; // a plain Shabbes
const CHANUKAH = "2027-12-25"; // Shabbes Chanukah 5788
const CHOL_HAMOED = "2027-04-24"; // Shabbes Chol Hamoed Pesach 5787
const sun = (sat: string) => new Date(new Date(`${sat}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

let cat = 0;
beforeAll(async () => {
  [{ id: cat }] = await db.insert(schema.categories).values({ name: "Jumping Balloons" } as never).returning();
});

describe("the calculation", () => {
  it("the dates used here are the right kinds of Shabbes", () => {
    expect(kinds(REGULAR).kinds.has("shabbos")).toBe(true);
    expect(mutzePeriod(REGULAR)).toBe("regular");
    expect(mutzePeriod(CHANUKAH)).toBe("chanukah");
    expect(mutzePeriod(CHOL_HAMOED)).toBe("cholHamoed");
  });
  it("percent and minus, never below $0.00", () => {
    expect(mutzeUnitCents(10000, { mode: "percent", percent: 100 })).toBe(10000);
    expect(mutzeUnitCents(10000, { mode: "percent", percent: 75 })).toBe(7500);
    expect(mutzeUnitCents(10000, { mode: "percent", percent: 50 })).toBe(5000);
    expect(mutzeUnitCents(10000, { mode: "percent", percent: 150 })).toBe(15000);
    expect(mutzeUnitCents(10000, { mode: "minus", cents: 2000 })).toBe(8000);
    expect(mutzeUnitCents(10000, { mode: "minus", cents: 15000 })).toBe(0);
  });
  it("the form and the saved value", () => {
    expect(ruleFromForm("percent", "75")).toEqual({ mode: "percent", percent: 75 });
    expect(ruleFromForm("minus", "20")).toEqual({ mode: "minus", cents: 2000 });
    expect(ruleFromForm("minus", "$20.5")).toEqual({ mode: "minus", cents: 2050 });
    for (const [m, v] of [["percent", "0"], ["percent", "201"], ["percent", "7.5"], ["minus", "abc"], ["minus", "-5"], ["other", "5"]]) expect("error" in ruleFromForm(m, v)).toBe(true);
    expect(parseMutzeRule(undefined)).toEqual({ mode: "percent", percent: 100 });
    expect(parseMutzeRule("percent:999")).toEqual({ mode: "percent", percent: 100 });
    expect(parseMutzeRule("minus:2000")).toEqual({ mode: "minus", cents: 2000 });
  });
  it("the line names it", () => {
    expect(mutzeLabel({ mode: "percent", percent: 75 })).toBe("Mutze Shabbes price (75% of one-day price)");
    expect(mutzeLabel({ mode: "minus", cents: 2000 })).toBe("Mutze Shabbes price (one-day price minus $20.00)");
    expect(discountLabel("Mutze Shabbes price (75% of one-day price)", 2500)).toBe("Mutze Shabbes price (75% of one-day price), minus $25.00");
  });
  it("only a Shabbes Saturday picked up that Sunday is Mutze Shabbes alone", () => {
    expect(isMutzeAlone({ eventDate: REGULAR, pickupDate: sun(REGULAR) })).toBe(true);
    expect(isMutzeAlone({ eventDate: REGULAR, pickupDate: "2027-01-18" })).toBe(false); // kept past Sunday
    expect(isMutzeAlone({ eventDate: "2027-01-15", pickupDate: "2027-01-17" })).toBe(false); // Friday plus Mutze Shabbes
    expect(isMutzeAlone({ eventDate: "2027-01-17", pickupDate: "2027-01-18" })).toBe(false);
  });
  it("100 percent changes nothing", () => {
    expect(mutzeAdjustment([{ qty: 2, unitPriceCents: 10000 }], { mode: "percent", percent: 100 })).toBeNull();
  });
});

const line = (id: number, unit: number, qty = 1, category = "Jumping Balloons") => ({ id, productId: id, qty, unitPriceCents: unit, category });
const offer = (sat: string, lines: ReturnType<typeof line>[], s: Record<string, unknown>, pickupDate = sun(sat)) =>
  bestOfferFor(db as never, { id: 0, customerId: null, eventDate: sat, pickupDate, spanDays: 0 }, lines, s as never, async () => null);

describe("each period uses its own setting (one calculation for every channel)", () => {
  const s = { mutzePriceChanukah: "percent:100", mutzePriceCholHamoed: "percent:50", mutzePriceRegular: "minus:2000" };
  it("Chanukah 100%: priced as before", async () => {
    expect(await offer(CHANUKAH, [line(1, 10000)], s)).toEqual({ discountCents: 0, note: null });
  });
  it("Chol Hamoed 50%", async () => {
    expect(await offer(CHOL_HAMOED, [line(1, 10000)], s)).toEqual({ discountCents: 5000, note: "Mutze Shabbes price (50% of one-day price)" });
  });
  it("regular weeks minus $20 on a multi-item cart; an extra (ocean balls) keeps its price", async () => {
    const r = await offer(REGULAR, [line(1, 10000, 2), line(2, 15000), line(3, 1500, 1, "Ocean balls")], s);
    expect(r).toEqual({ discountCents: 3 * 2000, note: "Mutze Shabbes price (one-day price minus $20.00)" });
  });
  it("75% and minus more than the price (= $0.00)", async () => {
    expect((await offer(REGULAR, [line(1, 10000), line(2, 4000)], { mutzePriceRegular: "percent:75" })).discountCents).toBe(3500);
    expect((await offer(REGULAR, [line(1, 10000), line(2, 4000)], { mutzePriceRegular: "minus:12000" })).discountCents).toBe(14000);
  });
  it("Friday plus Mutze Shabbes and a booking kept past Sunday are not changed", async () => {
    const st = { ...s, mutzePriceRegular: "percent:50", mutzePriceChanukah: "percent:50" };
    // Chol Hamoed Friday + Mutze Shabbes keeps its own price; a Chanukah Friday to Sunday is two full days (decision 38)
    expect((await offer("2028-04-14", [line(1, 10000)], st, "2028-04-16")).note).toBe("Friday and Mutze Shabbes: one and a half days");
    expect((await offer("2027-12-24", [line(1, 10000)], st, "2027-12-26")).note).toBe("Closed day: 2 days");
    expect(String((await offer(REGULAR, [line(1, 10000)], st, "2027-01-18")).note)).not.toMatch(/Mutze Shabbes price/);
  });
});

describe("the receipt and the payment breakdown", () => {
  const day = (offerDiscountCents: number, offerNote: string | null) => ({
    order: { id: 1, status: "PENDING_PAYMENT", eventDate: REGULAR, pickupDate: sun(REGULAR), subtotalCents: 20000 - offerDiscountCents, totalCents: 20000 - offerDiscountCents, deliveryFeeCents: 0, taxCents: 0, taxPercent: "0", paidCents: 0, offerDiscountCents, offerNote },
    items: [{ qty: 2, name: "Jumping Balloon - Wheel Thrill", unitPriceCents: 10000 }],
  });
  it("75%: the line names it and the total due matches", () => {
    const b = payBreakdown([day(5000, "Mutze Shabbes price (75% of one-day price)")] as never, { paidNowCents: 15000 });
    expect(b.discounts).toEqual([{ label: "Mutze Shabbes price (75% of one-day price), minus $50.00", cents: -5000 }]);
    expect(b.totalDueCents).toBe(15000);
  });
  it("over 100%: its own line, and the total due includes it", () => {
    const b = payBreakdown([day(-10000, "Mutze Shabbes price (150% of one-day price)")] as never);
    expect(b.days[0].lines).toContainEqual({ label: "Mutze Shabbes price (150% of one-day price)", cents: 10000 });
    expect(b.totalDueCents).toBe(30000);
  });
});

describe("a saved order and its invoice", () => {
  it("staff Mutze Shabbes booking at 75%: the order and the invoice", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("mutzePriceRegular", "percent:75");
    const [p] = await db.insert(schema.products).values({ categoryId: cat, name: "Wheel Thrill", priceCents: 10000, quantity: 3 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: REGULAR, pickupDate: sun(REGULAR), subtotalCents: 20000 } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 2, unitPriceCents: 10000 });
    const { refreshOrderTotals } = await import("@/lib/orders");
    await refreshOrderTotals(o.id);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.offerDiscountCents).toBe(5000);
    expect(after.offerNote).toBe("Mutze Shabbes price (75% of one-day price)");
    expect(after.subtotalCents).toBe(15000);
    const { docFromBooking } = await import("@/lib/invoices");
    const doc = await docFromBooking(o.id, "invoice", null);
    expect(doc.discountCents).toBe(5000);
    expect(doc.notes).toBe("Discount: Mutze Shabbos price (75% of one-day price)" /* written Shabbos on the invoice, deep check Z15 */);
    await saveSetting("mutzePriceRegular", "percent:100");
  });
  it("an offer that adds to the rentals is an invoice line, never a refused draft", async () => {
    const [p] = await db.insert(schema.products).values({ categoryId: cat, name: "Castle", priceCents: 10000, quantity: 3 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-04", pickupDate: "2027-02-08", subtotalCents: 15000, offerDiscountCents: -5000, offerNote: "Thursday to Sunday: 1.5 times the rental" } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    const { docFromBooking } = await import("@/lib/invoices");
    const doc = await docFromBooking(o.id, "invoice", null);
    expect(doc.discountCents).toBe(0);
    expect(doc.subtotalCents).toBe(15000);
  });
});

describe("the Owner's form (Offers page)", () => {
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ chanukahMode: "percent", chanukahValue: "100", cholHamoedMode: "percent", cholHamoedValue: "100", regularMode: "percent", regularValue: "100", ...o })) f.set(k, v);
    return f;
  };
  const saved = async () => Object.fromEntries((await db.select().from(schema.appSettings)).map((r) => [r.key, r.value]));
  it("saves each period and writes the audit log", async () => {
    const { saveMutzePriceAction } = await import("@/app/admin/(app)/offers/actions");
    await expect(saveMutzePriceAction(form({ chanukahValue: "75", regularMode: "minus", regularValue: "20" }))).rejects.toThrow("NEXT_REDIRECT");
    const s = await saved();
    expect(s.mutzePriceChanukah).toBe("percent:75");
    expect(s.mutzePriceRegular).toBe("minus:2000");
    expect(s.phoneMutzeRegularWeeks).toBe(false);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "settings.mutze_price"));
    expect(audit).toHaveLength(1);
  });
  it("a wrong value saves nothing", async () => {
    const { saveMutzePriceAction } = await import("@/app/admin/(app)/offers/actions");
    await expect(saveMutzePriceAction(form({ chanukahValue: "500" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(decodeURIComponent(h.redirects.at(-1)!)).toMatch(/Not saved: Chanukah/);
    expect((await saved()).mutzePriceChanukah).toBe("percent:75");
  });
  it("phone regular weeks (lines approved Nov 30, 2026, 1:03 AM ET): Off by default; the Owner can turn it On and Off", async () => {
    const { saveMutzePriceAction } = await import("@/app/admin/(app)/offers/actions");
    expect(phoneMutzeRegularWeek(REGULAR, { phoneMutzeRegularWeeks: false })).toBe(false);
    await expect(saveMutzePriceAction(form({ phoneMutzeRegularWeeks: "on" }))).rejects.toThrow("NEXT_REDIRECT");
    expect((await saved()).phoneMutzeRegularWeeks).toBe(true);
    expect(phoneMutzeRegularWeek(REGULAR, { phoneMutzeRegularWeeks: true })).toBe(true);
    await expect(saveMutzePriceAction(form({}))).rejects.toThrow("NEXT_REDIRECT");
    expect((await saved()).phoneMutzeRegularWeeks).toBe(false);
  });
});

describe("New booking's live total", () => {
  it("uses the same Mutze Shabbes price as the saved order", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("mutzePriceRegular", "percent:75");
    const [p] = await db.insert(schema.products).values({ categoryId: cat, name: "Slide", priceCents: 10000, quantity: 3 } as never).returning();
    const { quoteBooking } = await import("@/lib/order-pricing");
    const q = await quoteBooking({ items: [{ productId: p.id, qty: 1 }], eventDate: REGULAR, thuSun: false, phone: null, address: null });
    expect(q.offerCents).toBe(2500);
    await saveSetting("mutzePriceRegular", "percent:100");
  });
});
