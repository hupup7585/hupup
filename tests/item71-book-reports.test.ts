import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 71, Bookkeeping part (new plan, Abraham, Dec 2, 2026): the Owner's own bookkeeping reports on Bookkeeping >
   Reports: a one-sheet bookkeeping report to start from, with chosen columns in a chosen order. Built-in reports stay. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { getSettings } from "@/lib/settings";
import { bookReportBases, buildCustomBookReport, customBookReports, parseCustomBookReports } from "@/lib/custom-book-reports";
import { saveCustomBookReportsAction, undoCustomBookReportsAction } from "@/app/admin/(app)/bookkeeping/custom-report-actions";

const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("Item 71: the Owner's own bookkeeping reports", () => {
  it("offers the one-sheet bookkeeping reports with their columns", async () => {
    const bases = await bookReportBases("2026-12-02");
    const ledger = bases.find((b) => b.id === "ledger");
    expect(ledger?.columns.length).toBeGreaterThan(2);
    expect(bases.some((b) => b.id === "aging")).toBe(false); // two sheets: not offered
  });

  it("is saved with checks, built with the chosen columns, logged and undone", async () => {
    const bases = await bookReportBases("2026-12-02");
    const cols = bases.find((b) => b.id === "ledger")!.columns;
    const mine = { id: "r_for_the_accountant", name: "For the accountant", base: "ledger" as const, columns: [cols[2], cols[0], "Not a column"], on: true };
    expect((await saveCustomBookReportsAction([{ ...mine, name: "" }])).ok).toBe(false);
    expect((await saveCustomBookReportsAction([{ ...mine, columns: ["Not a column"] }])).ok).toBe(false);
    expect((await saveCustomBookReportsAction([mine])).ok).toBe(true);
    const saved = customBookReports(await st());
    expect(saved[0].columns).toEqual([cols[2], cols[0]]);
    const sheets = await buildCustomBookReport(saved[0], "2026-01-01", "2026-12-31", "month");
    expect(sheets[0].header).toEqual([cols[2], cols[0]]);
    expect((await undoCustomBookReportsAction()).ok).toBe(true);
    expect(customBookReports(await st())).toEqual([]);
    expect(parseCustomBookReports([{ ...mine, base: "constructor" }])).toEqual([]);
  });

  it("the download route and the Reports tab use them", () => {
    expect(readFileSync("src/app/api/admin/books/export/route.ts", "utf8")).toContain("buildCustomBookReport(own");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toContain("<OwnBookReports");
  });
});
