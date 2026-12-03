import { describe, expect, it, vi } from "vitest";

/* Books deep check B-31 (Dec 3, 2026): per sales tax period, the tax collected, the tax paid for it, what is still
   owed, and Filed (date, confirmation, amount). Mark as Filed and Paid records a "Sales tax" payment with the period and
   the filing, once; the balance sheet still balances. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import * as B from "@/lib/books";

describe("sales tax owed and filed", () => {
  it("owed = collected - paid; filed once; balance sheet balances", async () => {
    const TF = await import("@/lib/books-tax-filings");
    const R = await import("@/lib/books-reports");
    await B.addEntry({ entryDate: "2027-04-10", kind: "income", amountCents: 10_813, rentalCents: 10_000, taxCents: 813, method: "cash", county: "Orange" }, null);
    const period = B.salesTaxPeriods(2027).find((p) => p.label === "Mar - May 2027")!;
    let [row] = await TF.taxOwedByPeriod([period]);
    expect(row).toMatchObject({ collectedCents: 813, paidCents: 0, owedCents: 813, filing: null });
    const before = await R.balanceSheet("2027-06-30");
    await expect(TF.markTaxFiled({ period, filedOn: "2027-05-20", amountCents: 813 }, null)).rejects.toThrow("after its period ends");
    const f = await TF.markTaxFiled({ period, filedOn: "2027-06-18", confirmation: "NY-778899", amountCents: 813 }, null);
    expect(f).toMatchObject({ periodLabel: "Mar - May 2027", filedOn: "2027-06-18", confirmation: "NY-778899", amountCents: 813 });
    await expect(TF.markTaxFiled({ period, filedOn: "2027-06-19", amountCents: 813 }, null)).rejects.toThrow("already marked filed");
    [row] = await TF.taxOwedByPeriod([period]);
    expect(row).toMatchObject({ collectedCents: 813, paidCents: 813, owedCents: 0 });
    expect(row.filing?.confirmation).toBe("NY-778899");
    const after = await R.balanceSheet("2027-06-30");
    expect(after.taxPayable).toBe(before.taxPayable - 813);
    expect(after.cash).toBe(before.cash - 813);
    expect(after.equity).toBe(before.equity);
    // a correction of the payment makes it owed again
    await B.reverseEntry(f.entryId!, "Paid twice by mistake", null, "2027-06-20");
    [row] = await TF.taxOwedByPeriod([period]);
    expect(row.owedCents).toBe(813);
  });

  it("the months of a filed period can be locked", async () => {
    const TF = await import("@/lib/books-tax-filings");
    const period = B.salesTaxPeriods(2027).find((p) => p.label === "Jun - Aug 2027")!;
    expect(await TF.monthsToLock(period, "2027-08-15")).toEqual(["2027-06", "2027-07"]);
    expect(TF.findTaxPeriod("Jun - Aug 2027", 2027, "quarterly")).toMatchObject({ from: "2027-06-01", to: "2027-08-31" });
  });
});
