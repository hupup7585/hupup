import { describe, expect, it } from "vitest";
import { payBreakdown, payBreakdownText } from "@/lib/pay-breakdown";

/* Deep check Nov 27, 9:00 AM, P25: an extra charge saved as a negative offer (Thursday to Sunday, a closed day booked from
   the day before, Friday plus Mutze Shabbes) was left out of the pay page, payment link email and receipt lines: they
   added up to $234.38 while "Total due" (and Sola) charged $334.38, and the receipt said "Total due: $234.38". Now the
   extra shows in the day's "Rentals" line and every line adds up to the total. A real discount is unchanged. */
const day = (offerDiscountCents: number, totalCents: number, offerNote: string, status = "PENDING_PAYMENT", paidCents = 0) => ({
  order: { id: 1, status, eventDate: "2026-12-03", pickupDate: "2026-12-07", subtotalCents: 20000 - offerDiscountCents, totalCents, paidCents, deliveryFeeCents: 1000, taxCents: 2438, taxPercent: "8.125", offerDiscountCents, offerNote },
  items: [{ qty: 1, name: "Castle", unitPriceCents: 20000 }],
});
const sum = (b: ReturnType<typeof payBreakdown>) => b.days.reduce((n, d) => n + d.lines.reduce((m, l) => m + l.cents, 0), 0) + b.discounts.reduce((n, l) => n + l.cents, 0) - b.paidSoFarCents;

describe("deep check 09:00 P25: the lines add up to what is charged", () => {
  it("Thursday to Sunday (+$100.00): Total due $334.38 and the lines add up to it; no 'Discount' line", () => {
    const b = payBreakdown([day(-10000, 33438, "Thursday to Sunday: 1.5 times the rental")]);
    expect(b.totalDueCents).toBe(33438);
    expect(sum(b)).toBe(33438);
    expect(b.discounts).toEqual([]);
    // Abraham, Nov 28, 2026, 11:35 PM: the extra half day is "Second day (50% off)" (it was "Rentals")
    expect(b.days[0].lines).toContainEqual({ label: "Second day (50% off)", cents: 10000 });
    expect(b.days[0].lines.some((l) => l.label === "Rentals")).toBe(false);
  });
  it("the receipt for that payment says Total due $334.38", () => {
    const b = payBreakdown([day(-10000, 33438, "Thursday to Sunday: 1.5 times the rental", "CONFIRMED", 33438)], { paidNowCents: 33438 });
    expect(b.totalDueCents).toBe(33438);
    expect(payBreakdownText(b)).toContain("$334.38");
    expect(payBreakdownText(b)).not.toContain("$234.38");
  });
  it("a real discount ($25.00 off) is listed under Discount as before", () => {
    const b = payBreakdown([day(2500, 20938, "4th Sunday free")]);
    expect(b.totalDueCents).toBe(20938);
    expect(sum(b)).toBe(20938);
    expect(b.discounts).toEqual([{ label: "Offer: 4th Sunday free, minus $25.00", cents: -2500 }]);
    expect(b.days[0].lines.some((l) => l.label === "Rentals")).toBe(false);
  });
});
