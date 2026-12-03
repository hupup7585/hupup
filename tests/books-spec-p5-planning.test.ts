import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-6, P5-7, P5-9 (Dec 3, 2026): budget, 90-day cash forecast, free to spend; off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { budgetVsActual, cashForecast, freeToSpend, parseBudget, planningOn } from "@/lib/books-planning";
import { BOOKS_OPTIONS } from "@/lib/books-options";

describe("Books Spec P5 planning", () => {
  it("off to start; budget lines are checked", async () => {
    expect(await planningOn()).toBe(false);
    expect(parseBudget("Fuel = 400.00\n\nRepairs = $1,250").lines).toEqual([{ category: "Fuel", cents: 40000 }, { category: "Repairs", cents: 125000 }]);
    expect(parseBudget("Fuel 400").error).toMatch(/Category = amount/);
    expect(parseBudget("Fuel = 1\nfuel = 2").error).toMatch(/listed twice/);
    expect(BOOKS_OPTIONS.find((o) => o.key === "booksBudget")!.text!.check("bad")).toMatch(/Category = amount/);
  });
  it("budget against what was spent in the month", async () => {
    await saveSetting("booksBudget", "Fuel = 400.00\nRepairs = 100.00");
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-03", kind: "expense", category: "Fuel", amountCents: 15000 },
      { entryDate: "2026-11-20", kind: "expense", category: "fuel", amountCents: 5000 },
      { entryDate: "2026-11-21", kind: "expense", category: "Repairs", amountCents: 12000 },
      { entryDate: "2026-12-01", kind: "expense", category: "Fuel", amountCents: 99999 },
    ] as never);
    const b = await budgetVsActual("2026-11");
    expect(b.rows).toEqual([
      { category: "Fuel", budgetCents: 40000, actualCents: 20000, leftCents: 20000 },
      { category: "Repairs", budgetCents: 10000, actualCents: 12000, leftCents: -2000 },
    ]);
  });
  it("forecast: bills and recurring go out, starting from the books' cash; free to spend takes off bills and the cushion", async () => {
    await saveSetting("bookOpeningCashCents", "100000");
    await saveSetting("bookOpeningDate", "2026-11-01");
    await db.insert(schema.bookBills).values({ vendor: "Fuel Co", amountCents: 30000, billDate: "2026-12-01", dueDate: "2026-12-10" });
    await db.insert(schema.bookRecurring).values({ vendor: "Phone", amountCents: 5000, frequency: "monthly", nextDate: "2026-12-15" } as never);
    const f = await cashForecast("2026-12-03");
    expect(f.weeks).toHaveLength(13);
    const start = f.startCents;
    expect(f.weeks[0].outCents).toBe(0);
    expect(f.weeks[1].outCents).toBe(35000); // the bill on Dec 10 and the phone on Dec 15
    expect(f.weeks.reduce((t, w) => t + w.outCents, 0)).toBe(30000 + 5000 * 3); // Dec 15, Jan 15, Feb 15
    expect(f.weeks[12].endCents).toBe(start - 45000);
    expect(f.assumptions.length).toBeGreaterThan(3);
    await saveSetting("booksCashCushion", "100.00");
    const fr = await freeToSpend("2026-12-03");
    expect(fr.billsCents).toBe(30000);
    expect(fr.freeCents).toBe(fr.cashCents - 30000 - fr.taxCents - fr.heldCents - 10000);
    expect(fr.warning).toMatch(/not the bank balance/);
  });
});
