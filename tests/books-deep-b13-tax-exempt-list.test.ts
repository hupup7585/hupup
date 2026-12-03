import { describe, expect, it, vi } from "vitest";

/* Books deep check B-13 (Dec 3, 2026): the tax-exempt sales list (organization, exempt number, amount, county,
   certificate on file, form sent), without a certificate first; its total equals the period's exempt sales. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

describe("tax-exempt sales list", () => {
  it("with and without a certificate; total equals the summary's exempt sales", async () => {
    const [school] = await db.insert(schema.customers).values({ name: "Monroe School", phone: "+18455550901" }).returning();
    const [file] = await db.insert(schema.bookFiles).values({ name: "st119.pdf", contentType: "application/pdf", sizeBytes: 3, data: Buffer.from("pdf") }).returning();
    const mk = async (fileId: number | null, ex: string | null, date: string) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: school.id, eventDate: date, pickupDate: date, subtotalCents: 20_000, taxCents: 0, totalCents: 20_000, paidCents: 20_000, refundedCents: 0, taxExempt: true, exemptNumber: ex, exemptFileId: fileId, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
      await B.recordBookingPayment(o.id, 20_000, "check", null, date);
      return o.id;
    };
    const withFile = await mk(file.id, "EX-123456", "2027-04-02");
    const without = await mk(null, null, "2027-04-05");
    const [plain] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-04-03", pickupDate: "2027-04-03", subtotalCents: 10_000, taxCents: 813, totalCents: 10_813, paidCents: 10_813, refundedCents: 0, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
    await B.recordBookingPayment(plain.id, 10_813, "cash", null, "2027-04-03");
    const R = await import("@/lib/books-reports");
    const x = await R.taxExemptSales("2027-04-01", "2027-04-30");
    expect(x.rows.map((r) => [r.orderId, r.certificateOnFile, r.exemptNumber, r.organization, r.cents])).toEqual([
      [without, false, null, "Monroe School", 20_000],
      [withFile, true, "EX-123456", "Monroe School", 20_000],
    ]);
    expect(x.totalCents).toBe((await R.salesTaxSummary("2027-04-01", "2027-04-30")).exemptCents);
    const [sheet] = await R.buildBookReport("tax-exempt", "2027-04-01", "2027-04-30");
    expect(sheet.rows.at(-1)).toEqual(["Total", null, null, null, 400, null, null, null]);
  });
});
