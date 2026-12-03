import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { expenseCategoryOf, expensesByCategory } from "@/lib/books-reports";

/* Books Spec P5-3 (Dec 3, 2026): from a report total to its entries. The Ledger's filter uses the report's own rule, so
   the entries shown always add up to the total pressed. */
const e = (kind: string, category: string | null, amountCents: number) => ({ kind, category, amountCents }) as never;

describe("Books Spec P5-3: drill-down", () => {
  it("every Expenses by Category total equals the entries the Ledger shows for it", () => {
    const entries = [e("expense", "Fuel", 1000), e("expense", "Fuel", 500), e("expense", null, 200), e("expense", "Sales tax paid", 9000), e("processor_fee", "Fees", 70), e("contractor", "Wages", 4000), e("income", "Bookings", 50000)];
    const totals = expensesByCategory(entries);
    expect(totals.map((t) => t.category).sort()).toEqual(["Fuel", "Payment processor fees", "Staff and contractors", "Uncategorized"]);
    for (const t of totals) expect(entries.filter((x) => expenseCategoryOf(x) === t.category).reduce((s, x: { amountCents: number }) => s + x.amountCents, 0), t.category).toBe(t.cents);
    expect(expenseCategoryOf(e("income", "Bookings", 1))).toBeNull();
    expect(expenseCategoryOf(e("expense", "Sales tax paid", 1))).toBeNull();
  });
  it("the report links each amount and month to the Ledger, which shows a way back to all entries", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toMatch(/tab=ledger&from=\$\{from\}&to=\$\{to\}&expcat=\$\{encodeURIComponent\(r\.category\)\}/);
    expect(page).toMatch(/<Ledger from=\{from\} to=\{to\} expcat=\{sp\.expcat\} \/>/);
    expect(page).toMatch(/Show All Entries/);
    expect(page.match(/data-drill/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
