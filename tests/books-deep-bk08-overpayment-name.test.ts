import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-08 (Dec 3, 2026): the name for money paid above the total. As built: "Overpayment (refund due)"
   (not a tip, not taxable). Customer credit balance, or the accountant's own name, change only the name shown. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { recordBookingPayment } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { buildBookReport, categoryShown, entriesBetween, salesTaxSummary } from "@/lib/books-reports";

async function overpaid() {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-09-09", pickupDate: "2027-09-09", subtotalCents: 10_000, taxCents: 0, totalCents: 10_000, paidCents: 0, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
  await recordBookingPayment(o.id, 10_000, "cash", "c1", "2027-09-09");
  // a second charge on the paid order: the whole of it is above the total
  await recordBookingPayment(o.id, 2_500, "cash", "c2", "2027-09-09");
  return o.id;
}

describe("name for money paid above the total", () => {
  it("each choice: the name shown changes; never a sale", async () => {
    await saveSetting("booksOverpaidExtra", "refund");
    await saveSetting("booksOptionsAccountantOk", "booksOverpaidExtra");
    await overpaid();
    const ledger = async () => ((await buildBookReport("ledger", "2027-09-01", "2027-09-30"))[0].rows as unknown[][]).map((r) => r[3]);
    for (const [choice, custom, name] of [["", "", "Overpayment (refund due)"], ["credit", "", "Customer credit balance"], ["custom", "Customer deposits payable", "Customer deposits payable"]] as const) {
      await saveSetting("booksOverpaymentName", choice);
      await saveSetting("booksOverpaymentCustom", custom);
      await entriesBetween("2027-09-01", "2027-09-30");
      expect(categoryShown("Overpayment (refund due)")).toBe(name);
      expect(categoryShown("Bookings")).toBe("Bookings");
      expect(await ledger()).toContain(name);
      const s = await salesTaxSummary("2027-09-01", "2027-09-30");
      expect(s.taxableCents + s.exemptCents + s.nonTaxableCents).toBeLessThanOrEqual(10_000);
    }
  });
});
