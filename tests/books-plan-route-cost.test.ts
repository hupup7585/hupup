import { describe, expect, it, vi } from "vitest";

/* Complete Rental System A550 (Books plan N62; Dec 3, 2026): delivery day costs. Off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { routeCostOn, routeCosts } from "@/lib/books-more-reports";

describe("Books plan N62: delivery day costs", () => {
  it("off to start", async () => {
    expect(await routeCostOn()).toBe(false);
  });
  it("stops, miles (corrections replace), fuel and labor per day, cost per stop", async () => {
    const o = (eventDate: string, pickupDate: string, status = "CONFIRMED") => db.insert(schema.orders).values({ status, channel: "PHONE", eventDate, pickupDate, subtotalCents: 10000, totalCents: 10000, paidCents: 0 } as never);
    await o("2026-11-10", "2026-11-11");
    await o("2026-11-10", "2026-11-11");
    await o("2026-11-10", "2026-11-11", "CANCELLED");
    const [m1] = await db.insert(schema.bookMileage).values({ tripDate: "2026-11-10", milesTenths: 300 }).returning();
    await db.insert(schema.bookMileage).values({ tripDate: "2026-11-10", milesTenths: 420, correctsId: m1.id });
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-10", kind: "expense", category: "Fuel and vehicle", amountCents: 6000, method: "card" },
      { entryDate: "2026-11-10", kind: "contractor", category: "Wages", amountCents: 10000, method: "cash" },
      { entryDate: "2026-11-10", kind: "expense", category: "Supplies", amountCents: 999, method: "card" },
    ] as never);
    const r = await routeCosts("2026-11-01", "2026-11-30");
    expect(r[0]).toMatchObject({ day: "2026-11-10", deliveries: 2, pickups: 0, milesTenths: 420, vehicleCents: 6000, laborCents: 10000, stops: 2, perStopCents: 8000 });
    expect(r[1]).toMatchObject({ day: "2026-11-11", pickups: 2, perStopCents: 0 });
  });
});
