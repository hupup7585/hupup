import { describe, expect, it } from "vitest";
import { expensesByCategory, pnl } from "@/lib/books-reports";

/* Deep check Nov 30, 11:58 AM ET, B3: sales tax paid to the state (an expense in a "Sales tax" category, as the
   balance sheet reads it) is not taken off profit a second time: income already leaves out the tax collected. */
const base = { rentalCents: 0, deliveryCents: 0, servicesCents: 0, tipCents: 0, taxCents: 0, category: null as string | null };
const rows = [
  { ...base, entryDate: "2026-07-05", kind: "income", amountCents: 108125, rentalCents: 100000, taxCents: 8125 },
  { ...base, entryDate: "2026-07-20", kind: "expense", amountCents: 8125, category: "Sales tax" },
  { ...base, entryDate: "2026-07-21", kind: "expense", amountCents: 5000, category: "Repairs" },
] as never[];

describe("deep check 11:58 B3: P&L and sales tax paid", () => {
  it("net profit is income less real expenses; tax paid is not an expense", () => {
    const [r] = pnl(rows, "month");
    expect(r.totalIncome).toBe(100000);
    expect(r.totalExpenses).toBe(5000);
    expect(r.net).toBe(95000);
    expect(r.expenses["Sales tax"]).toBeUndefined();
    expect(expensesByCategory(rows).map((c) => c.category)).toEqual(["Repairs"]);
  });
});
