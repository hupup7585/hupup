import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Nov 28, 2026, 11:35 PM: "Second day (50% off)" for every one-and-a-half-day booking. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SECOND_DAY_LABEL, extraLineLabel } from "@/lib/second-day";
import { OFFER_NOTES } from "@/lib/offers";
import { payBreakdown, payBreakdownText } from "@/lib/pay-breakdown";

const day = (offerDiscountCents: number, offerNote: string, items: { qty: number; name: string; unitPriceCents: number }[], delivery = 2000, tax = 0) => {
  const rentals = items.reduce((t, i) => t + i.qty * i.unitPriceCents, 0) - offerDiscountCents;
  return {
    order: { id: 1, status: "PENDING_PAYMENT", eventDate: "2027-01-21", pickupDate: "2027-01-25", subtotalCents: rentals, totalCents: rentals + delivery + tax, paidCents: 0, deliveryFeeCents: delivery, taxCents: tax, taxPercent: "8.125", offerDiscountCents, offerNote },
    items,
  };
};
const sum = (b: ReturnType<typeof payBreakdown>) => b.days.reduce((n, d) => n + d.lines.reduce((m, l) => m + l.cents, 0), 0) + b.discounts.reduce((n, l) => n + l.cents, 0);

describe("Second day (50% off)", () => {
  it("each one-and-a-half-day case gets exactly that label", () => {
    expect(SECOND_DAY_LABEL).toBe("Second day (50% off)");
    for (const n of [OFFER_NOTES.thuSun, OFFER_NOTES.friMutze, "Closed day: one and a half days"]) expect(extraLineLabel(n)).toBe("Second day (50% off)");
    expect(extraLineLabel("Closed day: 2 days")).toBe("Closed day: 2 days"); // Chanukah: two full days, its own name
    expect(extraLineLabel("Mutze Shabbes price (150% of one-day price)")).toBe("Mutze Shabbes price (150% of one-day price)");
  });
  it("one $200 item for 1.5 days: 1 × item $200.00 and Second day (50% off) $100.00", () => {
    const b = payBreakdown([day(-10000, OFFER_NOTES.thuSun, [{ qty: 1, name: "Castle", unitPriceCents: 20000 }], 0, 0)] as never);
    expect(b.days[0].lines).toEqual([{ label: "1 × Castle", cents: 20000 }, { label: "Delivery", cents: 0 }, { label: "Sales tax (8.125%)", cents: 0 }, { label: "Second day (50% off)", cents: 10000 }]);
    expect(b.totalDueCents).toBe(30000);
  });
  it("a multi-item cart with delivery and tax adds up to the total; never 'Rentals'", () => {
    for (const note of [OFFER_NOTES.thuSun, OFFER_NOTES.friMutze, "Closed day: one and a half days"]) {
      const items = [{ qty: 2, name: "Castle", unitPriceCents: 20000 }, { qty: 1, name: "Slide", unitPriceCents: 15000 }];
      const extra = 27500; // half of $550.00
      const tax = Math.round(((55000 + extra + 3000) * 8.125) / 100);
      const b = payBreakdown([day(-extra, note, items, 3000, tax)] as never);
      expect(sum(b)).toBe(55000 + extra + 3000 + tax);
      expect(b.totalDueCents).toBe(55000 + extra + 3000 + tax);
      expect(b.days[0].lines.some((l) => l.label === "Rentals")).toBe(false);
      expect(payBreakdownText(b)).toContain("Second day (50% off)");
    }
  });
  it("the invoice has the line and adds up", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 2 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-21", pickupDate: "2027-01-25", subtotalCents: 30000, totalCents: 32000, deliveryFeeCents: 2000, taxCents: 0, offerDiscountCents: -10000, offerNote: OFFER_NOTES.thuSun } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const { docFromBooking, docDetail } = await import("@/lib/invoices");
    const doc = await docFromBooking(o.id, "invoice", null);
    const d = await docDetail(doc.id);
    expect(d!.lines.map((l) => [l.description, l.detail, l.unitCents])).toContainEqual(["Jumping Balloon - Castle", "Sun, Jan 24, 2027 – Second day (50% off)", 10000]); // Abraham, Nov 29, 2026: one dated line per item
    expect(doc.amountCents).toBe(32000);
  });
  it("the order page and the bookkeeping export show it", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("data-second-day");
    expect(readFileSync("src/app/api/admin/orders.csv/route.ts", "utf8")).toContain("extraLineLabel(o.offer_note)");
  });
});
