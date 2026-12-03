import { describe, expect, it, vi } from "vitest";

/* Complete Rental System A753, A785 (Books plan N24, N61; Dec 3, 2026). Off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as R from "@/lib/books-more-reports";

describe("Books plan: KPIs by month, phone and text costs", () => {
  it("off to start", async () => {
    for (const k of Object.keys(R.MORE_REPORTS_3) as R.MoreReport3Key[]) expect(await R.moreReport3On(k)).toBe(false);
  });
  it("KPIs: bookings, booked, average, new and repeat", async () => {
    const [a] = await db.insert(schema.customers).values({ name: "Ann", phone: "8455550121" } as never).returning();
    const o = (eventDate: string, v: Partial<typeof schema.orders.$inferInsert> = {}) => db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 10000, totalCents: 10000, paidCents: 0, ...v });
    await o("2026-09-01", { customerId: a.id });
    await o("2026-10-05", { customerId: a.id, totalCents: 20000 });
    await o("2026-10-06");
    await o("2026-10-07", { status: "CANCELLED" });
    expect(await R.kpiByMonth("2026-10-01", "2026-10-31")).toEqual([{ month: "2026-10", bookings: 2, bookedCents: 30000, averageCents: 15000, newCustomers: 0, repeatBookings: 1 }]);
  });
  it("phone and text costs: expenses in a phone or telecom category, with taxes", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-10-03", kind: "expense", category: "Phone and software", amountCents: 5000, taxCents: 600, method: "card" },
      { entryDate: "2026-10-20", kind: "expense", category: "Telecom", amountCents: 2000, method: "card" },
      { entryDate: "2026-10-21", kind: "expense", category: "Supplies", amountCents: 9000, method: "card" },
    ] as never);
    expect(await R.telecomCosts("2026-10-01", "2026-10-31")).toEqual([{ month: "2026-10", costCents: 7000, taxCents: 600, bills: 2 }]);
  });
});
