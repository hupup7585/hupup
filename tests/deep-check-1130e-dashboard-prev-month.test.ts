import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A23: the Dashboard compared "This month" with the same number of days back, not the month before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { kpis, previousPeriod } from "@/lib/admin-queries";

describe("A23: the period before", () => {
  it("a calendar month is compared with the month before; a year with the year before; a week as before", () => {
    expect(previousPeriod("2026-12-01", "2026-12-31")).toEqual({ prevFrom: "2026-11-01", prevTo: "2026-11-30" });
    expect(previousPeriod("2027-03-01", "2027-03-31")).toEqual({ prevFrom: "2027-02-01", prevTo: "2027-02-28" });
    expect(previousPeriod("2027-01-01", "2027-01-31")).toEqual({ prevFrom: "2026-12-01", prevTo: "2026-12-31" });
    expect(previousPeriod("2028-01-01", "2028-12-31")).toEqual({ prevFrom: "2027-01-01", prevTo: "2027-12-31" });
    expect(previousPeriod("2026-11-29", "2026-12-05")).toEqual({ prevFrom: "2026-11-22", prevTo: "2026-11-28" });
  });
  it("a booking on Oct 31 is not in December's comparison", async () => {
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-10-31", pickupDate: "2026-11-01", subtotalCents: 50000, totalCents: 50000 });
    expect((await kpis("2026-12-01", "2026-12-31")).prevRevenue).toBe(0);
    expect((await kpis("2026-11-01", "2026-11-30")).prevRevenue).toBe(50000);
  });
});
