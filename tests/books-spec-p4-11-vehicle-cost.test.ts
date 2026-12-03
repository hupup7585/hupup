import { describe, expect, it, vi } from "vitest";

/* Books Spec P4-11 (Dec 3, 2026): vehicle cost per mile; off to start; each expense once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { vehicleCostPerMile } from "@/lib/books-vehicle-cost";

describe("Books Spec P4-11: vehicle cost per mile", () => {
  it("off until categories are set; then the vehicle expenses over the miles logged", async () => {
    expect(await vehicleCostPerMile("2026-11-01", "2026-11-30")).toBeNull();
    await saveSetting("booksVehicleCategories", " fuel , Vehicle Repairs");
    await addEntry({ entryDate: "2026-11-03", kind: "expense", category: "Fuel", amountCents: 12000, method: "card" } as never, null);
    await addEntry({ entryDate: "2026-11-10", kind: "expense", category: "Vehicle Repairs", amountCents: 38000, method: "check", checkNo: "7" } as never, null);
    await addEntry({ entryDate: "2026-11-12", kind: "expense", category: "Supplies", amountCents: 9999, method: "cash" } as never, null);
    await db.insert(schema.bookMileage).values([
      { tripDate: "2026-11-03", milesTenths: 1505, vehicle: "Van 1", purpose: "Delivery" },
      { tripDate: "2026-11-20", milesTenths: 495, vehicle: "Van 2", purpose: "Delivery" },
    ] as never);
    const v = (await vehicleCostPerMile("2026-11-01", "2026-11-30"))!;
    expect(v).toMatchObject({ costCents: 50000, miles: 200, perMileCents: 250 });
    expect(v.byCategory).toEqual([{ category: "Fuel", cents: 12000 }, { category: "Vehicle Repairs", cents: 38000 }]);
    expect((await vehicleCostPerMile("2026-12-01", "2026-12-31"))!.perMileCents).toBeNull();
  });
});
