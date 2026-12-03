import { describe, expect, it, vi } from "vitest";

/* Books deep check B-02 (Dec 3, 2026): a payment corrected down comes off each part by the order's shares; the sales
   tax report's taxable sales and tax drop, the exempt sales do not. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { correctPaidAmount } from "@/lib/payment-correct";
import { todayISO } from "@/lib/dates";

const by = { userId: null, name: "Owner" };
const order = async (exempt = false) => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 10_000, taxCents: exempt ? 0 : 813, totalCents: exempt ? 10_000 : 10_813, paidCents: exempt ? 10_000 : 10_813, refundedCents: 0, taxExempt: exempt, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning();
  await B.recordBookingPayment(o.id, exempt ? 10_000 : 10_813, "cash", null, todayISO());
  return o.id;
};

describe("a payment corrected down", () => {
  it("$108.13 (tax $8.13) corrected to $50.00: tax drops by its share, taxable sales by the rest; exempt unchanged", async () => {
    const R = await import("@/lib/books-reports");
    const t = todayISO();
    const before = await R.salesTaxSummary(t, t);
    const id = await order();
    expect((await correctPaidAmount(id, 5_000, "Typed wrong", by)).ok).toBe(true);
    const lines = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    const fix = lines.find((l) => l.amountCents < 0)!;
    expect(fix.amountCents).toBe(-5_813);
    expect(fix.taxCents).toBe(-(813 - Math.round((813 * 5_000) / 10_813)));
    expect(fix.taxCents).toBe(-437);
    expect(fix.rentalCents).toBe(-5_376);
    expect(lines.reduce((s, l) => s + l.taxCents, 0)).toBe(376);
    const after = await R.salesTaxSummary(t, t);
    expect(after.taxCents - before.taxCents).toBe(376);
    expect(after.taxableCents - before.taxableCents).toBe(4_624);
    expect(after.exemptCents).toBe(before.exemptCents);
    // the P&L total is the money: $50.00 in all
    const entries = (await R.entriesBetween(t, t)).filter((e) => e.orderId === id);
    const row = R.pnl(entries, "month")[0];
    expect(row.totalIncome + row.taxCollected).toBe(5_000);
  });
  it("a tax exempt order's correction lowers its exempt sales", async () => {
    const R = await import("@/lib/books-reports");
    const t = todayISO();
    const before = await R.salesTaxSummary(t, t);
    const id = await order(true);
    await correctPaidAmount(id, 4_000, "Typed wrong", by);
    const after = await R.salesTaxSummary(t, t);
    expect(after.exemptCents - before.exemptCents).toBe(4_000);
    expect(after.taxCents).toBe(before.taxCents);
    expect(after.taxableCents).toBe(before.taxableCents);
  });
});
