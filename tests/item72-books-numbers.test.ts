import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 72 (new plan, Abraham, Dec 2, 2026): Bookkeeping numbers: aging days, bank match days and the 1099 amount (only
   with the accountant's OK). With nothing changed everything is as today (R5); tax periods and entry kinds locked (R7). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { agingBucket } from "@/lib/books";
import { agingBuckets, agingDays, bankMatchDays, parseAgingDays, threshold1099For } from "@/lib/books-settings";
import { saveBooksNumbersAction, undoBooksNumbersAction } from "@/app/admin/(app)/bookkeeping/books-numbers-actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const today = { agingDays: "30, 60, 90", matchDays: "5", amount1099: "", accountantOk: false };

describe("Item 72: bookkeeping numbers", () => {
  it("with nothing changed works as today", async () => {
    const s = await st();
    expect(agingBuckets(agingDays(s))).toEqual(["current", "1-30", "31-60", "61-90", "90+"]);
    expect(agingBucket("2026-01-01", "2026-01-01")).toBe("current");
    expect(agingBucket("2026-01-01", "2026-01-31")).toBe("1-30");
    expect(agingBucket("2026-01-01", "2026-02-01")).toBe("31-60");
    expect(agingBucket("2026-01-01", "2026-04-02")).toBe("90+");
    expect(bankMatchDays(s)).toBe(5);
    expect(threshold1099For(2025, s)).toBe(60_000);
    expect(threshold1099For(2026, s)).toBe(200_000);
  });

  it("checks the aging days and uses the 1099 amount only with the accountant's OK", () => {
    expect(parseAgingDays("60, 30")).toBeNull();
    expect(parseAgingDays("0")).toBeNull();
    expect(agingBuckets([15, 45])).toEqual(["current", "1-15", "16-45", "45+"]);
    expect(agingBucket("2026-01-01", "2026-01-20", [15, 45])).toBe("16-45");
    expect(threshold1099For(2026, { books1099Cents: "100000" })).toBe(200_000);
    expect(threshold1099For(2026, { books1099Cents: "100000", books1099AccountantOk: "yes" })).toBe(100_000);
  });

  it("is saved by the Owner with checks, logged, and undone", async () => {
    expect((await saveBooksNumbersAction({ ...today, agingDays: "90, 30" })).ok).toBe(false);
    expect((await saveBooksNumbersAction({ ...today, agingDays: "  " })).message).toBe("No changes."); // blank = today's 30, 60, 90
    expect((await saveBooksNumbersAction({ ...today, matchDays: "" })).message).toBe("No changes."); // blank = today's 5
    expect((await saveBooksNumbersAction({ ...today, matchDays: "40" })).ok).toBe(false);
    expect((await saveBooksNumbersAction({ ...today, amount1099: "1000" })).ok).toBe(false);
    expect((await saveBooksNumbersAction(today)).message).toBe("No changes.");
    expect((await saveBooksNumbersAction({ agingDays: "15, 45", matchDays: "3", amount1099: "1,000", accountantOk: true })).ok).toBe(true);
    const s = await st();
    expect(agingDays(s)).toEqual([15, 45]);
    expect(bankMatchDays(s)).toBe(3);
    expect(threshold1099For(2026, s)).toBe(100_000);
    expect((await undoBooksNumbersAction()).ok).toBe(true);
    const back = await st();
    expect(agingDays(back)).toEqual([30, 60, 90]);
    expect(threshold1099For(2026, back)).toBe(200_000);
  });

  it("Bookkeeping reads the numbers and shows the locked lists", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain("agingBuckets(agingDays(");
    expect(page).toContain("Bookkeeping Numbers");
    expect(page).toContain("Locked: the sales tax due day");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8")).toContain("bankMatchDays(");
    expect(readFileSync("src/lib/books-reports.ts", "utf8")).toContain("threshold1099For(year");
  });
});

/* Open question 3 for Abraham (built around it): sales tax once a year, only with the accountant's OK. */
describe("Item 72: sales tax filing", () => {
  it("stays quarterly unless annual is chosen with the accountant's OK", async () => {
    const { salesTaxFrequency } = await import("@/lib/books-settings");
    const { salesTaxPeriods } = await import("@/lib/books");
    expect(salesTaxFrequency({})).toBe("quarterly");
    expect(salesTaxFrequency({ booksSalesTaxFrequency: "annual" })).toBe("quarterly");
    expect(salesTaxFrequency({ booksSalesTaxFrequency: "annual", booksTaxAccountantOk: "yes" })).toBe("annual");
    expect(salesTaxPeriods(2028, "annual")).toEqual([{ label: "Mar 2027 - Feb 2028", from: "2027-03-01", to: "2028-02-29", due: "2028-03-20", kind: "annual" }]);
    expect(salesTaxPeriods(2026)).toHaveLength(4);
  });

  it("is saved only with the accountant's OK, and undone", async () => {
    const { saveBooksNumbersAction, undoBooksNumbersAction } = await import("@/app/admin/(app)/bookkeeping/books-numbers-actions");
    const { getSettings } = await import("@/lib/settings");
    const { salesTaxFrequency } = await import("@/lib/books-settings");
    const base = { agingDays: "30, 60, 90", matchDays: "5", amount1099: "", accountantOk: false };
    expect((await saveBooksNumbersAction({ ...base, salesTaxFrequency: "annual" })).ok).toBe(false);
    expect((await saveBooksNumbersAction({ ...base, salesTaxFrequency: "annual", taxAccountantOk: true })).ok).toBe(true);
    expect(salesTaxFrequency((await getSettings()) as unknown as Record<string, unknown>)).toBe("annual");
    expect((await undoBooksNumbersAction()).ok).toBe(true);
    expect(salesTaxFrequency((await getSettings()) as unknown as Record<string, unknown>)).toBe("quarterly");
  });
});
