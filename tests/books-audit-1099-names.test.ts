import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 2, 2026: the 1099 list grouped by the exact name typed, so one person typed two ways was two people,
   each under the 1099 amount. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addEntry } from "@/lib/books";
import { people1099 } from "@/lib/books-reports";

describe("1099 list", () => {
  it("the same name in other capitals or spacing is one person, and needs a 1099 together", async () => {
    await addEntry({ entryDate: "2027-03-01", kind: "contractor", amountCents: 120_000, method: "check", checkNo: "501", personName: "John Smith" } as never, null);
    await addEntry({ entryDate: "2027-05-01", kind: "contractor", amountCents: 100_000, method: "check", checkNo: "502", personName: " john  smith " } as never, null);
    await addEntry({ entryDate: "2027-05-02", kind: "contractor", amountCents: 50_000, method: "check", checkNo: "503", personName: "Jane Doe" } as never, null);
    const rows = await people1099(2027);
    expect(rows).toEqual([
      { name: "John Smith", cents: 220_000, payments: 2, needs1099: true },
      { name: "Jane Doe", cents: 50_000, payments: 1, needs1099: false },
    ]);
  });
});

describe("mileage by vehicle", () => {
  it("the same vehicle in other capitals or spacing is one vehicle", async () => {
    const { db, schema } = await import("@/lib/db");
    const { mileageSummary } = await import("@/lib/books-reports");
    await db.insert(schema.bookMileage).values([
      { tripDate: "2027-09-01", vehicle: "Van 1", milesTenths: 125, purpose: "Delivery" },
      { tripDate: "2027-09-02", vehicle: " van  1 ", milesTenths: 75, purpose: "Delivery" },
      { tripDate: "2027-09-03", vehicle: "Truck", milesTenths: 100, purpose: "Delivery" },
      { tripDate: "2027-09-04", vehicle: null, milesTenths: 10, purpose: "Delivery" },
    ] as never);
    const m = await mileageSummary("2027-09-01", "2027-09-30");
    expect(m.totalTenths).toBe(310);
    expect(m.byVehicle).toEqual([{ vehicle: "Van 1", tenths: 200 }, { vehicle: "Truck", tenths: 100 }, { vehicle: "Unnamed vehicle", tenths: 10 }]);
  });
});
