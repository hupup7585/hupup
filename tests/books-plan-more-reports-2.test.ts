import { describe, expect, it, vi } from "vitest";

/* Complete Rental System A743, A745, A758 (Books plan, later phase; Dec 3, 2026). Off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as R from "@/lib/books-more-reports";

describe("Books plan: overdue, delivery fees and tips, year against year", () => {
  it("off to start", async () => {
    for (const k of Object.keys(R.MORE_REPORTS_2) as R.MoreReport2Key[]) expect(await R.moreReport2On(k)).toBe(false);
  });
  it("overdue: event passed with money due; holds and future events left out", async () => {
    const o = (v: Partial<typeof schema.orders.$inferInsert>) => db.insert(schema.orders).values({ status: "DELIVERED", channel: "PHONE", eventDate: "2026-11-20", pickupDate: "2026-11-21", subtotalCents: 10000, totalCents: 10000, paidCents: 4000, ...v }).returning();
    const [late] = await o({});
    await o({ eventDate: "2026-12-20", pickupDate: "2026-12-21" });
    await o({ status: "ON_HOLD" });
    await o({ paidCents: 10000 });
    expect(await R.overdueReport("2026-12-03")).toEqual([expect.objectContaining({ orderId: late.id, dueCents: 6000, daysLate: 13 })]);
  });
  it("delivery fees and tips, and year against year, less refunds", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-03-05", kind: "income", category: "Bookings", amountCents: 11000, deliveryCents: 1000, tipCents: 500, method: "card" },
      { entryDate: "2026-03-09", kind: "refund", category: "Bookings", amountCents: 2000, tipCents: 500, method: "card" },
      { entryDate: "2025-03-01", kind: "income", category: "Bookings", amountCents: 7000, method: "cash" },
    ] as never);
    expect(await R.feesTipsReport("2026-01-01", "2026-12-31")).toEqual([{ month: "2026-03", deliveryCents: 1000, tipCents: 0 }]);
    const y = await R.yearCompare(2026);
    expect(y.rows[2]).toEqual({ month: "March", thisYearCents: 9000, lastYearCents: 7000, changeCents: 2000 });
    expect([y.thisYearCents, y.lastYearCents]).toEqual([9000, 7000]);
  });
});
