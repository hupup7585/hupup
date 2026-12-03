import { describe, expect, it, vi } from "vitest";

/* Books deep check B-23 (Dec 3, 2026): "Count Sales Tax By" (Date paid = today; Rental date with the accountant's OK).
   A November payment for a December 6 delivery is in Sep-Nov by date paid and in Dec-Feb by rental date; money with no
   booking stays by its date; over the whole span the totals are equal. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";

const booking = async (eventDate: string, paidOn: string) => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate, pickupDate: eventDate, subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 10_813, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
  await B.recordBookingPayment(o.id, 10_813, "cash", null, paidOn);
  return o.id;
};

describe("count sales tax by", () => {
  it("date paid (today) and rental date; the totals over the span are equal", async () => {
    await booking("2026-12-06", "2026-11-20");
    await booking("2026-11-15", "2026-11-10");
    await B.addEntry({ entryDate: "2026-11-25", kind: "income", amountCents: 1_083, taxCents: 83, method: "cash", county: "Orange" }, null);
    const R = await import("@/lib/books-reports");
    const fall = (b?: "paid" | "rental") => R.salesTaxSummary("2026-09-01", "2026-11-30", b);
    const winter = (b?: "paid" | "rental") => R.salesTaxSummary("2026-12-01", "2027-02-28", b);
    expect((await fall()).basis).toBe("paid");
    expect(await fall()).toMatchObject({ taxCents: 813 * 2 + 83, taxableCents: 20_000 + 1_000 });
    expect(await winter()).toMatchObject({ taxCents: 0 });
    expect(await fall("rental")).toMatchObject({ basis: "rental", taxCents: 813 + 83, taxableCents: 10_000 + 1_000 });
    expect(await winter("rental")).toMatchObject({ taxCents: 813, taxableCents: 10_000 });
    const sum = async (b: "paid" | "rental") => (await fall(b)).taxCents + (await winter(b)).taxCents;
    expect(await sum("rental")).toBe(await sum("paid"));
  });

  it("the option needs the accountant's OK; the export says the basis", async () => {
    const R = await import("@/lib/books-reports");
    await saveSetting("booksTaxBasis", "rental");
    expect(await R.taxBasis()).toBe("paid");
    await saveSetting("booksOptionsAccountantOk", "booksTaxBasis");
    expect(await R.taxBasis()).toBe("rental");
    const [sheet] = await R.buildBookReport("sales-tax", "2026-12-01", "2027-02-28");
    expect(sheet.rows.at(-1)).toEqual(["Counted by the rental date", null, null, null, null]);
  });
});
