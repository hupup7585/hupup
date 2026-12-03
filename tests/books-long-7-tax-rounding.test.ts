import { describe, expect, it, vi } from "vitest";

/* LONG LIST item 7 (Dec 3, 2026): sales tax in every report that shows it: the Orange County, NY rate (8.125%), rounded
   half up to the cent once per order; paid in parts, every report adds up to exactly the order's tax. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { taxOn } from "@/lib/pricing";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("the Orange County rate and rounding", () => {
  it("8.125% to start; half a cent rounds up; never floating point drift", () => {
    expect(SETTING_DEFAULTS.salesTaxPercent).toBe("8.125");
    expect(taxOn(80, "8.125")).toBe(7); // 6.5 cents
    expect(taxOn(40, "8.125")).toBe(3); // 3.25 cents
    expect(taxOn(10_000, "8.125")).toBe(813); // 812.5 cents
    expect(taxOn(14_845, "8.125")).toBe(1206); // 1206.156
    expect(taxOn(1_000_000, "8.125")).toBe(81_250);
    expect(taxOn(0, "8.125")).toBe(0);
  });
});

describe("every report with tax adds up to the order's tax", () => {
  it("an order paid in three parts: entries, P&L, sales tax by county, balance sheet and QuickBooks", async () => {
    const sub = 12_345;
    const fee = 2_500;
    const tax = taxOn(sub + fee, "8.125");
    const total = sub + fee + tax;
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: sub, deliveryFeeCents: fee, taxCents: tax, totalCents: total, paidCents: 0, refundedCents: 0, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
    await B.recordBookingPayment(o.id, 5_101, "cash", null, "2027-02-01");
    await B.recordBookingPayment(o.id, 5_101, "cash", null, "2027-02-02");
    await B.recordBookingPayment(o.id, total - 10_202, "cash", null, "2027-02-03");
    const R = await import("@/lib/books-reports");
    const entries = await R.entriesBetween("2027-02-01", "2027-02-28");
    expect(entries.reduce((t, e) => t + e.taxCents, 0)).toBe(tax);
    expect(R.pnl(entries, "month")[0].taxCollected).toBe(tax);
    expect(R.pnl(entries, "quarter")[0].taxCollected).toBe(tax);
    const s = await R.salesTaxSummary("2027-02-01", "2027-02-28");
    expect(s.taxCents).toBe(tax);
    expect(s.taxableCents).toBe(sub + fee);
    expect(s.rows.find((r) => r.county.startsWith("Orange"))?.taxCents).toBe(tax);
    const bs = await R.balanceSheet("2027-02-28");
    expect(bs.taxPayable).toBe(tax);
    const iif = R.quickbooksIif(entries);
    const taxLines = iif.split("\r\n").filter((l) => l.includes("Sales Tax Payable"));
    expect(taxLines.reduce((t, l) => t + Math.round(Number(l.split("\t")[5]) * 100), 0)).toBe(-tax);
  });
  it("a refund takes its tax back out of every report", async () => {
    const R = await import("@/lib/books-reports");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-08-10", pickupDate: "2027-08-11", subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 0, refundedCents: 0, deliveryAddress: "5 Elm St, Monroe, NY 10950" }).returning();
    await B.recordBookingPayment(o.id, 10_813, "cash", null, "2027-08-01");
    await B.addEntry({ entryDate: "2027-08-05", kind: "refund", category: "Bookings", amountCents: 10_813, taxCents: 813, method: "cash", orderId: o.id, source: "manual" }, null);
    const entries = await R.entriesBetween("2027-08-01", "2027-08-31");
    expect(R.pnl(entries, "month")[0].taxCollected).toBe(0);
    expect((await R.salesTaxSummary("2027-08-01", "2027-08-31")).taxCents).toBe(0);
  });
});
