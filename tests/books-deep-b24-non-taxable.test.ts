import { describe, expect, it, vi } from "vitest";

/* Books deep check B-24 (Dec 3, 2026): only a booking ticked Tax exempt is an exempt sale. A $0-tax booking that is not
   exempt (a zone rate of 0%) is a non-taxable sale with its reason, on the Tax tab and in the export; payments booked
   earlier with the old guess are read the same way. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

const order = async (o: Partial<typeof schema.orders.$inferInsert>) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-04-04", pickupDate: "2027-04-04", subtotalCents: 10_000, taxCents: 0, totalCents: 10_000, paidCents: 10_000, deliveryAddress: "1 Main St, Monroe, NY 10950", ...o }).returning())[0];

describe("non-taxable sales", () => {
  it("a 0% zone booking is non-taxable, not exempt; a ticked one is exempt; a taxed one is taxable", async () => {
    const zero = await order({ taxPercent: "0" });
    const ex = await order({ taxExempt: true, exemptNumber: "EX-123456" });
    const taxed = await order({ taxCents: 813, totalCents: 10_813, paidCents: 10_813, taxPercent: "8.125" });
    await B.recordBookingPayment(zero.id, 10_000, "cash", null, "2027-04-04");
    await B.recordBookingPayment(ex.id, 10_000, "cash", null, "2027-04-04");
    await B.recordBookingPayment(taxed.id, 10_813, "cash", null, "2027-04-04");
    const entry = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, zero.id)))[0];
    expect(entry.taxExempt).toBe(false);
    const R = await import("@/lib/books-reports");
    const s = await R.salesTaxSummary("2027-04-01", "2027-04-30");
    expect(s).toMatchObject({ taxableCents: 10_000, exemptCents: 10_000, nonTaxableCents: 10_000, taxCents: 813 });
    expect(s.nonTaxable).toEqual([{ date: "2027-04-04", orderId: zero.id, cents: 10_000, reason: "Tax rate 0% (zone or county rate)" }]);
    expect((await R.taxExemptSales("2027-04-01", "2027-04-30")).rows.map((r) => r.orderId)).toEqual([ex.id]);
    const sheets = await R.buildBookReport("sales-tax", "2027-04-01", "2027-04-30");
    expect(sheets[0].header).toEqual(["County", "Taxable sales", "Tax-exempt sales", "Non-taxable sales", "Sales tax collected"]);
    expect(sheets[1]).toMatchObject({ name: "Non-taxable sales", rows: [["2027-04-04", zero.id, 100, "Tax rate 0% (zone or county rate)"]] });
  });

  it("a payment booked earlier with the old guess (exempt from $0 tax) is read as non-taxable", async () => {
    const old = await order({ eventDate: "2027-05-05", pickupDate: "2027-05-05" });
    await B.addEntry({ entryDate: "2027-05-05", kind: "income", amountCents: 10_000, rentalCents: 10_000, method: "cash", orderId: old.id, taxExempt: true, county: "Orange", source: "auto" }, null);
    const R = await import("@/lib/books-reports");
    expect(await R.salesTaxSummary("2027-05-01", "2027-05-31")).toMatchObject({ exemptCents: 0, nonTaxableCents: 10_000 });
    expect(R.nonTaxableReason(null)).toBe("No sales tax on the booking");
  });
});
