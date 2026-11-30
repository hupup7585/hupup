import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A9: the balance sheet "as of" a date took a whole year of depreciation for that year. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { balanceSheet, depreciation } from "@/lib/books-reports";

describe("A9: equipment on the balance sheet", () => {
  it("$12,000 bought Jan 1, 2025 over 5 years: $9,400 on Jan 31, 2026, $7,200 on Dec 31, 2026", async () => {
    await db.insert(schema.bookEquipment).values({ name: "Castles A9", purchaseDate: "2025-01-01", costCents: 1_200_000, qty: 1, lifeYears: 5 } as never);
    expect((await balanceSheet("2026-01-31")).equipment).toBe(940_000);
    expect((await balanceSheet("2026-12-31")).equipment).toBe(720_000);
    expect((await balanceSheet("2025-06-30")).equipment).toBe(1_080_000);
  });
  it("the yearly depreciation list (whole year) is unchanged", async () => {
    const [q] = (await depreciation(2026)).filter((x) => x.name === "Castles A9");
    expect(q.thisYearCents).toBe(240_000);
    expect(q.bookValueCents).toBe(720_000);
  });
});
