import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-06 (Dec 3, 2026): bank interest and owner money in the sales tax report: as today (counted as
   money in), not sales at all, or their own exempt line. Needs the accountant's OK. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addEntry } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { salesTaxSummary } from "@/lib/books-reports";
import { INTEREST_OWNER_LINE, isInterestOrOwnerMoney } from "@/lib/books-options";

const total = (s: Awaited<ReturnType<typeof salesTaxSummary>>) => s.taxableCents + s.exemptCents + s.nonTaxableCents;

describe("bank interest and owner money", () => {
  it("which categories", () => {
    expect(isInterestOrOwnerMoney("Bank interest", "")).toBe(true);
    expect(isInterestOrOwnerMoney("Owner contribution", "")).toBe(true);
    expect(isInterestOrOwnerMoney("Bookings", "")).toBe(false);
    expect(isInterestOrOwnerMoney("Bank interest", "Savings")).toBe(false);
    expect(isInterestOrOwnerMoney("savings", "Savings")).toBe(true);
  });

  it("each choice", async () => {
    await addEntry({ entryDate: "2027-07-01", kind: "income", category: "Bank interest", amountCents: 1_000, method: "bank" }, null);
    await addEntry({ entryDate: "2027-07-02", kind: "income", category: "Owner contribution", amountCents: 50_000, method: "bank" }, null);
    await addEntry({ entryDate: "2027-07-03", kind: "income", category: "Walk-in", amountCents: 10_800, taxCents: 800, method: "cash" }, null);
    const sum = () => salesTaxSummary("2027-06-01", "2027-08-31");
    const today = await sum();
    expect(total(today)).toBe(61_000);
    // not applied without the accountant's OK
    await saveSetting("booksInterestOwnerMoney", "notSales");
    expect(total(await sum())).toBe(61_000);
    await saveSetting("booksOptionsAccountantOk", "booksInterestOwnerMoney");
    const out = await sum();
    expect(total(out)).toBe(10_000);
    expect(out.taxCents).toBe(800);
    await saveSetting("booksInterestOwnerMoney", "ownLine");
    const line = await sum();
    expect(line.rows.find((r) => r.county === INTEREST_OWNER_LINE)).toMatchObject({ exemptCents: 51_000, taxCents: 0 });
    expect(total(line)).toBe(61_000);
  });
});
