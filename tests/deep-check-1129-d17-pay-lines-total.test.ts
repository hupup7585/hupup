import { describe, expect, it } from "vitest";
import { payBreakdown, type BreakdownDay } from "@/lib/pay-breakdown";

/* Deep check Nov 29 08:58 D17: the pay page's lines add up to "Total due" and to the Sola charge (group.due: each day's
   total less its own payments). Before the fix, a day paid above its total (staff lowered it) took the extra off another
   day in the lines only: lines $50, Total due and the charge $100. */
const day = (id: number, total: number, paid: number): BreakdownDay => ({
  order: { id, status: "PENDING_PAYMENT", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: total, totalCents: total, paidCents: paid, deliveryFeeCents: 0, taxCents: 0, taxPercent: "0", offerDiscountCents: 0, offerNote: null },
  items: [{ qty: 1, name: "Castle", unitPriceCents: total }],
});
const groupDue = (ds: BreakdownDay[]) => ds.reduce((n, d) => n + Math.max(0, (d.order.totalCents ?? d.order.subtotalCents) - d.order.paidCents), 0); // orders.ts dueOf

describe("D17: pay page lines = Total due = the charge", () => {
  it("day A $100 paid $150, day B $100 unpaid: $100 due everywhere", () => {
    const ds = [day(1, 10000, 15000), day(2, 10000, 0)];
    const b = payBreakdown(ds);
    expect(b.totalDueCents).toBe(groupDue(ds)); // before the fix: 5000 vs 10000
    expect(b.totalDueCents).toBe(10000);
  });
  it("the usual cases are unchanged: a deposit on one day, nothing paid, a receipt", () => {
    expect(payBreakdown([day(1, 10000, 3000), day(2, 10000, 0)]).totalDueCents).toBe(17000);
    expect(payBreakdown([day(1, 10000, 0)]).totalDueCents).toBe(10000);
    expect(payBreakdown([day(1, 10000, 15000)], { paidNowCents: 5000 }).paidSoFarCents).toBe(10000);
  });
});
