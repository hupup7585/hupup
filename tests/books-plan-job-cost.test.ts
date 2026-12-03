import { describe, expect, it, vi } from "vitest";

/* Complete Rental System A773 (Books plan N54; Dec 3, 2026): profit per event. Off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { jobCostOn, jobCostReport } from "@/lib/books-more-reports";

describe("Books plan N54: profit per event", () => {
  it("off to start", async () => {
    expect(await jobCostOn()).toBe(false);
  });
  it("money in less refunds, before tax and tips; only costs entered with the booking number", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "PHONE", eventDate: "2026-11-10", pickupDate: "2026-11-11", subtotalCents: 20000, totalCents: 21600, paidCents: 21600 }).returning();
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-01", kind: "income", category: "Bookings", amountCents: 22100, taxCents: 1600, tipCents: 500, method: "card", orderId: o.id },
      { entryDate: "2026-11-12", kind: "refund", category: "Bookings", amountCents: 1000, method: "card", orderId: o.id },
      { entryDate: "2026-11-10", kind: "expense", category: "Fuel and vehicle", amountCents: 1500, method: "card", orderId: o.id },
      { entryDate: "2026-11-10", kind: "contractor", category: "Wages", amountCents: 4000, method: "cash", orderId: o.id },
      { entryDate: "2026-11-01", kind: "processor_fee", category: "Fees", amountCents: 700, method: "card", orderId: o.id },
      { entryDate: "2026-11-10", kind: "expense", category: "Supplies", amountCents: 9999, method: "card" },
    ] as never);
    const j = await jobCostReport("2026-11-01", "2026-11-30");
    expect(j.rows).toEqual([expect.objectContaining({ orderId: o.id, incomeCents: 19000, expenseCents: 1500, contractorCents: 4000, feeCents: 700, profitCents: 12800 })]);
    expect(j).toMatchObject({ incomeCents: 19000, costCents: 6200, profitCents: 12800 });
  });
});
