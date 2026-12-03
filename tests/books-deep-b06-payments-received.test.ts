import { describe, expect, it, vi } from "vitest";

/* Books deep check B-06 and B-32 (Dec 3, 2026): Payments received (by the day received, each payment by its own
   method) and Payments by method (per day, week, month or year; refunds minus; totals equal the ledger). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

describe("payments received and by method", () => {
  it("an order paid $100 cash and $50 by card shows twice, by the day received; a refund is minus", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-09-20", pickupDate: "2027-09-21", subtotalCents: 15_000, totalCents: 15_000, paidCents: 15_000, refundedCents: 0 }).returning();
    await B.recordBookingPayment(o.id, 10_000, "cash", null, "2027-09-01");
    await B.recordBookingPayment(o.id, 5_000, "sola", "ref-1", "2027-09-02");
    await B.addEntry({ entryDate: "2027-09-02", kind: "income", category: "Other", amountCents: 2_000, method: "other", notes: "Paid by Venmo.", source: "manual" }, null);
    await B.addEntry({ entryDate: "2027-09-03", kind: "income", category: "Other", amountCents: 700, method: "zelle", source: "manual" }, null);
    await B.addEntry({ entryDate: "2027-09-03", kind: "refund", category: "Bookings", amountCents: 1_000, method: "cash", orderId: o.id, source: "manual" }, null);
    await B.addEntry({ entryDate: "2027-09-03", kind: "expense", category: "Fuel", amountCents: 3_000, method: "cash", source: "manual" }, null);
    const R = await import("@/lib/books-reports");
    const entries = await R.entriesBetween("2027-09-01", "2027-09-30");
    const got = R.paymentsReceived(entries);
    expect(got.filter((p) => p.orderId === o.id).map((p) => [p.date, p.method, p.cents])).toEqual([["2027-09-01", "Cash", 10_000], ["2027-09-02", "Card (Sola)", 5_000], ["2027-09-03", "Cash", -1_000]]);
    expect(got.find((p) => p.cents === 2_000)?.method).toBe("Venmo");
    const days = R.paymentsByMethod(entries, "day");
    expect(days.methods.slice(0, 3)).toEqual(["Cash", "Zelle", "Card (Sola)"]);
    expect(days.rows.map((r) => [r.period, r.netCents])).toEqual([["2027-09-01", 10_000], ["2027-09-02", 7_000], ["2027-09-03", -300]]);
    expect(days.rows[2]).toMatchObject({ refundsCents: -1_000, byMethod: { Zelle: 700 } });
    const month = R.paymentsByMethod(entries, "month");
    expect(month.rows).toHaveLength(1);
    expect(month.rows[0].netCents).toBe(16_700);
    expect(R.paymentsByMethod(entries, "week").rows.map((r) => r.period)).toEqual(["Week of 2027-08-29"]);
    const sheets = await R.buildBookReport("payments-received", "2027-09-01", "2027-09-30");
    expect(sheets[0].rows).toHaveLength(5);
    expect((await R.buildBookReport("by-method", "2027-09-01", "2027-09-30", "month"))[0].rows).toHaveLength(1);
  });
});

describe("a report at its row limit says so", () => {
  it("adds a last row only at the limit", async () => {
    const { capNote } = await import("@/lib/reports");
    expect(capNote(9_999, 10_000)).toEqual([]);
    expect(capNote(10_000, 10_000)).toEqual([["More rows than shown (the first 10,000): narrow the dates."]]);
  });
});
