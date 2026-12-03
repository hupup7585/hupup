import { describe, expect, it, vi } from "vitest";

/* Books deep check B-44 (Dec 3, 2026): equipment sold or thrown away: depreciation stops after that month; no value
   left on the balance sheet; the gain or loss in that year's list; once only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { disposeEquipment } from "@/lib/books-equipment";

describe("equipment disposal", () => {
  it("depreciation stops after the disposal month", async () => {
    const R = await import("@/lib/books-reports");
    // $12,000 over 5 years = $2,400 a year, $200 a month, bought January 2027
    const [q] = await db.insert(schema.bookEquipment).values({ name: "Castle D44", purchaseDate: "2027-01-10", costCents: 1_200_000, qty: 1, lifeYears: 5 }).returning();
    const before = (await R.depreciation(2028)).find((x) => x.id === q.id)!;
    expect(before.thisYearCents).toBe(240_000);
    await expect(disposeEquipment(q.id, "2026-12-01", 0, null, null)).rejects.toThrow("before it was bought");
    await disposeEquipment(q.id, "2028-03-15", 700_000, "Sold to a camp", null);
    await expect(disposeEquipment(q.id, "2028-04-01", 0, null, null)).rejects.toThrow("Already marked");
    const y28 = (await R.depreciation(2028)).find((x) => x.id === q.id)!;
    expect(y28.thisYearCents).toBe(60_000); // Jan to Mar 2028
    expect(y28.accumulatedCents).toBe(300_000);
    expect(y28.bookValueCents).toBe(0);
    expect(y28.gainLossCents).toBe(700_000 - (1_200_000 - 300_000));
    const feb = (await R.depreciation(2028, 2)).find((x) => x.id === q.id)!;
    expect(feb.bookValueCents).toBe(1_200_000 - 280_000);
    const y29 = (await R.depreciation(2029)).find((x) => x.id === q.id)!;
    expect(y29.thisYearCents).toBe(0);
    expect(y29.gainLossCents).toBeNull();
  });
});
