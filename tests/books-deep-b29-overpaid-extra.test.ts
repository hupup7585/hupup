import { describe, expect, it, vi } from "vitest";

/* Books deep check B-29 (Dec 3, 2026): money paid above what is left on a booking is a tip (today) or, with "Money Paid
   Above the Total Is" set to owed back, its own "Overpayment (refund due)" entry that is not a sale. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";

const order = async () =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-04-04", pickupDate: "2027-04-04", subtotalCents: 10_000, taxCents: 0, totalCents: 10_000, paidCents: 12_000, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning())[0];
const entries = async (orderId: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId))).sort((a, b) => a.id - b.id);

describe("money paid above the total", () => {
  it("a tip by default (today)", async () => {
    const o = await order();
    await B.recordBookingPayment(o.id, 12_000, "cash", "p1", "2027-04-04");
    const e = await entries(o.id);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ category: "Bookings", amountCents: 12_000, rentalCents: 10_000, tipCents: 2_000 });
  });

  it("owed back: the extra is its own refund-due entry, not a sale; paying twice books nothing twice", async () => {
    await saveSetting("booksOverpaidExtra", "refund");
    await saveSetting("booksOptionsAccountantOk", "booksOverpaidExtra");
    const o = await order();
    await B.recordBookingPayment(o.id, 12_000, "cash", "p2", "2027-06-06");
    await B.recordBookingPayment(o.id, 12_000, "cash", "p2", "2027-06-06");
    const e = await entries(o.id);
    expect(e.map((x) => [x.category, x.amountCents, x.tipCents, x.ref])).toEqual([
      ["Bookings", 10_000, 0, "p2"],
      ["Overpayment (refund due)", 2_000, 0, "p2:extra"],
    ]);
    const R = await import("@/lib/books-reports");
    const s = await R.salesTaxSummary("2027-06-01", "2027-06-30");
    expect(s.taxableCents + s.exemptCents + s.nonTaxableCents).toBe(10_000);
    await saveSetting("booksOverpaidExtra", "");
  });
});
