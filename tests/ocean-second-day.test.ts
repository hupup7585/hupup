import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham, Sun Nov 29, 2026, 12:51 AM ET: "In general, the Ocean Balls stay for both days too. On the second day, they
   are also 50% off." Wheel Thrill $165 Mon + 200 ocean balls $10 Mon; the second day Tue: Wheel Thrill $82.50 and ocean
   balls $5.00, each its own line "Tue, Dec 1, 2026 – Second day (50% off)", after all the first-day items. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bestOffer, bestOfferFor, OFFER_NOTES, thuSunAdjustment } from "@/lib/offers";
import { payBreakdown, payBreakdownText } from "@/lib/pay-breakdown";
import { OCEAN_SECOND_DAY_LIVE, secondDayItemLines } from "@/lib/second-day";
import { checkBookable } from "@/lib/availability";
import { reserveItem } from "@/lib/orders";

const P: Record<string, number> = {};
const line = (id: number, name: string, unit: number, category: string, qty = 1) => ({ id, productId: id, qty, unitPriceCents: unit, category, name });

beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  const [oc] = await db.insert(schema.categories).values({ name: "Ocean Balls", sortOrder: 2, active: true }).returning();
  for (const [cat, name, price, qty] of [[b.id, "Wheel Thrill", 16500, 3], [oc.id, "200 Ocean Balls", 1000, 1]] as const) {
    const [p] = await db.insert(schema.products).values({ categoryId: cat, name, priceCents: price, quantity: qty, active: true }).returning();
    P[name] = p.id;
  }
});

async function booking(note: "span" | "thuSun" = "span") {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: note === "span" ? "2026-11-30" : "2027-01-21", pickupDate: note === "span" ? "2026-12-02" : "2027-01-25", spanDays: note === "span" ? 1.5 : null, subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) } as never)
    .returning();
  await db.insert(schema.orderItems).values([
    { orderId: o.id, productId: P["Wheel Thrill"], qty: 1, unitPriceCents: 16500 },
    { orderId: o.id, productId: P["200 Ocean Balls"], qty: 1, unitPriceCents: 1000 },
  ]);
  return o;
}

describe("ocean balls on the second day, 50% off", () => {
  it("decision 29 answered (Abraham, Nov 29, 2026, 3:48 PM): every channel charges the ocean balls' second day too", async () => {
    expect(OCEAN_SECOND_DAY_LIVE).toBe(true);
    const o = await booking();
    const r = await bestOffer(db, o.id, {} as never);
    expect(r).toEqual({ discountCents: -(8250 + 500), note: "Closed day: one and a half days" }); // the Wheel Thrill's and the ocean balls' half day
  });
  it("once approved (switch on): Abraham's example, $165 + $10 on Monday, $82.50 + $5.00 on Tuesday", () => {
    const ls = [line(1, "Wheel Thrill", 16500, "Jumping Balloons"), line(2, "200 Ocean Balls", 1000, "Ocean Balls")];
    expect(thuSunAdjustment(ls, true)).toBe(-(8250 + 500));
    expect(thuSunAdjustment(ls)).toBe(-8750); // on by default since decision 29
    expect(thuSunAdjustment(ls, false)).toBe(-8250);
  });
  it("Thursday to Sunday and Friday with Mutze Shabbes count the ocean balls too; a two-day (Chanukah) booking charges them two full days (decision 47)", async () => {
    const ls = [line(1, "Wheel Thrill", 16500, "Jumping Balloons"), line(2, "200 Ocean Balls", 1000, "Ocean Balls")];
    expect(thuSunAdjustment(ls, true)).toBe(-8750);
    const two = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2026-12-07", pickupDate: "2026-12-09", spanDays: 2 }, ls, {} as never, async () => null);
    expect(two.discountCents).toBe(-17500); // decision 47 (Abraham, Nov 29, 10:21 PM): every item a second full day, ocean balls too
  });
  it("odd cents: each line is halved on its own, so the lines add up to the charge exactly", () => {
    const ls = [line(1, "A", 16501, "Jumping Balloons"), line(2, "B", 999, "Ocean Balls", 3)];
    expect(thuSunAdjustment(ls, true)).toBe(-(Math.round(16501 / 2) + Math.round(2997 / 2)));
  });
  it("receipt and pay page: every first-day item first, then every second-day item, each line starting with its date", async () => {
    const items = [
      { qty: 1, name: "Wheel Thrill", unitPriceCents: 16500, categoryName: "Jumping Balloons" },
      { qty: 1, name: "200 Ocean Balls", unitPriceCents: 1000, categoryName: "Ocean Balls" },
    ];
    const order = { id: 9, status: "PENDING_PAYMENT", eventDate: "2026-11-30", pickupDate: "2026-12-02", subtotalCents: 26250, totalCents: 26250 + 1000, paidCents: 0, deliveryFeeCents: 1000, taxCents: 0, taxPercent: "0", offerDiscountCents: -8750, offerNote: "Closed day: one and a half days" };
    expect(secondDayItemLines(items, order, true)!.lines.map((l) => l.cents)).toEqual([8250, 500]);
    // live since decision 29: both items' second day, dated
    const b = payBreakdown([{ order, items }]);
    const lines = b.days[0].lines;
    expect(lines.slice(0, 4)).toEqual([
      { label: "1 × Wheel Thrill", cents: 16500, note: "Mon, Nov 30, 2026" },
      { label: "1 × 200 Ocean Balls", cents: 1000, note: "Mon, Nov 30, 2026" },
      { label: "1 × Wheel Thrill", cents: 8250, note: "Tue, Dec 1, 2026 – Second day (50% off)" },
      { label: "1 × 200 Ocean Balls", cents: 500, note: "Tue, Dec 1, 2026 – Second day (50% off)" },
    ]);
    expect(lines.some((l) => l.label === "Second day (50% off)" || l.label === "Rentals")).toBe(false);
    expect(lines.reduce((t, l) => t + l.cents, 0)).toBe(order.totalCents);
    expect(payBreakdownText(b)).toContain("Tue, Dec 1, 2026 – Second day (50% off)");
  });
  it("no Shabbes or Yom Tov date is printed: Friday plus Mutze Shabbes and a closed day show the plain label (decision 30)", () => {
    const items = [{ qty: 1, name: "Wheel Thrill", unitPriceCents: 16500, categoryName: "Jumping Balloons" }];
    const fri = secondDayItemLines(items, { offerNote: "Friday and Mutze Shabbes: one and a half days", offerDiscountCents: -8250, eventDate: "2026-12-04" })!;
    expect(fri.label).toBe("Second day (50% off)");
    expect(fri.secondDay).toBeNull();
    // a closed day: Thursday Sukkos 2027 booked from the Wednesday (Oct 13 2027 = Erev Sukkos is Thursday Oct 14? use the first day)
    const yt = secondDayItemLines(items, { offerNote: "Closed day: one and a half days", offerDiscountCents: -8250, eventDate: "2027-04-21" })!; // Erev Pesach, next day Yom Tov
    expect(yt.label).toBe("Second day (50% off)");
    const open = secondDayItemLines(items, { offerNote: "Closed day: one and a half days", offerDiscountCents: -8250, eventDate: "2026-11-30" })!;
    expect(open.label).toBe("Tue, Dec 1, 2026 – Second day (50% off)");
  });
  it("an older booking whose extra does not match the halves keeps the one line as before", () => {
    expect(secondDayItemLines([{ qty: 1, name: "Wheel Thrill", unitPriceCents: 16500, categoryName: "Jumping Balloons" }, { qty: 1, name: "200 Ocean Balls", unitPriceCents: 1000, categoryName: "Ocean Balls" }], { offerNote: "Closed day: one and a half days", offerDiscountCents: -8000, eventDate: "2026-11-30" })).toBeNull();
  });
  it("invoice: the first-day lines, then each item's dated second day, adding up to the booking", async () => {
    const o = await booking();
    await db.update(schema.orders).set({ offerDiscountCents: -8750, offerNote: "Closed day: one and a half days", subtotalCents: 26250, totalCents: 26250, deliveryFeeCents: 0, taxCents: 0 } as never).where(eq(schema.orders.id, o.id));
    const { docFromBooking, docDetail } = await import("@/lib/invoices");
    const d = await docDetail((await docFromBooking(o.id, "invoice", null)).id);
    expect(d!.lines.map((l) => [l.description, l.detail, l.qty, l.unitCents])).toEqual([
      ["Jumping Balloons - Wheel Thrill", "Mon, Nov 30, 2026", 1, 16500],
      ["Ocean Balls - 200 Ocean Balls", "Mon, Nov 30, 2026", 1, 1000],
      ["Jumping Balloons - Wheel Thrill", "Tue, Dec 1, 2026 – Second day (50% off)", 1, 8250],
      ["Ocean Balls - 200 Ocean Balls", "Tue, Dec 1, 2026 – Second day (50% off)", 1, 500],
    ]);
    expect(d!.doc.amountCents).toBe(26250);
  });
  it("phone total (decision 29): the total includes the ocean balls' second day, as the menu now says ($15 for 200 balls on a two-day booking)", async () => {
    const o = await booking();
    const { refreshOrderTotals } = await import("@/lib/orders");
    await refreshOrderTotals(o.id);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(row.subtotalCents).toBe(16500 + 1000 + 8250 + 500);
    expect(row.offerDiscountCents).toBe(-8750);
  });
  it("inventory: the ocean balls are held for both days (the second day is not free for another caller)", async () => {
    const r = await reserveItem({ orderId: null, productId: P["200 Ocean Balls"], qty: 1, eventDate: "2027-02-08", pickupDate: "2027-02-10", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) } as never);
    expect(r.ok).toBe(true);
    expect(await checkBookable(P["200 Ocean Balls"], 1, "2027-02-09")).toBeLessThanOrEqual(0); // Tuesday, the second day
  });
});
