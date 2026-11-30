import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 30, 2026 17:58 D10: Bookkeeping > Equipment "Depreciation so far" and "Value now" showed the Dec 31
   figures in the current year ($1,200 bought Nov 2, 2026 over 5 years: $40 so far on Nov 30, should be $20). In the
   current year they are now as of this month; "Depreciation {year}" stays the whole year for the accountant. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { depreciation } from "@/lib/books-reports";

describe("D10 depreciation so far", () => {
  it("as of November: one month, $20; the whole year: $40", async () => {
    await db.insert(schema.bookEquipment).values({ name: "Castle", purchaseDate: "2026-11-02", costCents: 120000, qty: 1, lifeYears: 5 } as never);
    const [nov] = await depreciation(2026, 11);
    expect(nov.accumulatedCents).toBe(2000);
    expect(nov.bookValueCents).toBe(118000);
    const [dec] = await depreciation(2026);
    expect(dec.thisYearCents).toBe(4000);
  });
  it("the Equipment card uses this month for so far / value now in the current year", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(src).toContain("depreciation(year, Number(today.slice(5, 7)))");
    expect(src).toContain("money((nowDep?.get(q.id) ?? q).accumulatedCents), money((nowDep?.get(q.id) ?? q).bookValueCents)");
  });
});
