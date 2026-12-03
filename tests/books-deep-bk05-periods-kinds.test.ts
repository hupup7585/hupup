import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-05 (Dec 3, 2026): the sales tax filing period (as today: changed only with the accountant's OK;
   or shown, not editable) and entry types (as today: the books' own; or the Owner may add types, booked as Income or
   Expense with the name as category). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { addEntry, salesTaxPeriods } from "@/lib/books";
import { getSettings, saveSetting } from "@/lib/settings";
import { salesTaxFrequency } from "@/lib/books-settings";
import { extraKindsNow, parseExtraKinds, resolveEntryKind } from "@/lib/books-options";
import { saveBooksNumbersAction } from "@/app/admin/(app)/bookkeeping/books-numbers-actions";
import { salesTaxSummary } from "@/lib/books-reports";

const base = { agingDays: "", matchDays: "", amount1099: "", accountantOk: false, countyTowns: "" };
const freq = async () => salesTaxFrequency((await getSettings()) as unknown as Record<string, unknown>);

describe("sales tax filing period", () => {
  it("as today: quarterly; monthly only with the accountant's OK; period totals follow", async () => {
    expect(await freq()).toBe("quarterly");
    expect((await saveBooksNumbersAction({ ...base, salesTaxFrequency: "monthly", taxAccountantOk: false })).ok).toBe(false);
    expect((await saveBooksNumbersAction({ ...base, salesTaxFrequency: "monthly", taxAccountantOk: true })).ok).toBe(true);
    expect(await freq()).toBe("monthly");
    await addEntry({ entryDate: "2027-04-10", kind: "income", amountCents: 10_800, taxCents: 800, method: "cash" } as never, null);
    const months = salesTaxPeriods(2027, "monthly");
    const april = months.find((p) => p.from === "2027-04-01")!;
    expect((await salesTaxSummary(april.from, april.to)).taxCents).toBe(800);
    const march = months.find((p) => p.from === "2027-03-01" && p.kind === "monthly")!;
    expect((await salesTaxSummary(march.from, march.to)).taxCents).toBe(0);
  });

  it("shown, not editable: the period in force stays", async () => {
    await saveSetting("booksTaxPeriodEdit", "shown");
    const before = await freq();
    const r = await saveBooksNumbersAction({ ...base, salesTaxFrequency: before === "quarterly" ? "annual" : "quarterly", taxAccountantOk: true });
    expect(r.ok).toBe(false);
    expect(await freq()).toBe(before);
    // other numbers still save
    expect((await saveBooksNumbersAction({ ...base, matchDays: "7", salesTaxFrequency: before, taxAccountantOk: true })).ok).toBe(true);
    expect(await freq()).toBe(before);
    await saveSetting("booksTaxPeriodEdit", "");
  });
});

describe("entry types", () => {
  it("reading the Owner's list", () => {
    expect(parseExtraKinds("Bank interest: in\nOwner draw: OUT")).toEqual([{ name: "Bank interest", dir: "in" }, { name: "Owner draw", dir: "out" }]);
    for (const bad of ["Bank interest", "x: sideways", "A: in\na: out", Array.from({ length: 11 }, (_, i) => `K${"abcdefghijk"[i]}: in`).join("\n")]) expect(parseExtraKinds(bad)).toBeNull();
  });

  it("locked (as today): the Owner's types are not offered or accepted; the books refuse a made-up type", async () => {
    await saveSetting("booksExtraKinds", "Bank interest: in");
    expect(await extraKindsNow()).toEqual([]);
    expect((await resolveEntryKind("extra:Bank interest", null)).kind).toBe("");
    await expect(addEntry({ entryDate: "2027-05-01", kind: "bank_interest" as never, amountCents: 100, method: "bank" }, null)).rejects.toThrow("Choose a type.");
  });

  it("the Owner may add types: booked as Income or Expense with the name as category", async () => {
    await saveSetting("booksEntryKinds", "ownerAdd");
    await saveSetting("booksExtraKinds", "Bank interest: in\nOwner draw: out");
    expect(await resolveEntryKind("extra:Bank interest", "x")).toEqual({ kind: "income", category: "Bank interest" });
    expect(await resolveEntryKind("extra:Owner draw", null)).toEqual({ kind: "expense", category: "Owner draw" });
    expect(await resolveEntryKind("expense", "Fuel")).toEqual({ kind: "expense", category: "Fuel" });
  });
});
