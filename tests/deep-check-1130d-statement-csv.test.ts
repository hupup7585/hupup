import { describe, expect, it } from "vitest";
import { parseStatementCsv } from "@/lib/books";

/* Deep check Nov 30 03:00 Z10: Bookkeeping's bank statement import. */
describe("Z10: statement CSV columns", () => {
  it("Chase card layout: the description is the Description column, not Transaction Date", () => {
    const csv = "Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n11/27/2026,11/28/2026,HOME DEPOT #1234,Home,Sale,-52.00,\n";
    const [r] = parseStatementCsv(csv);
    expect(r).toMatchObject({ lineDate: "2026-11-27", description: "HOME DEPOT #1234", amountCents: -5200 });
  });
  it("Debit Amount / Credit Amount columns: a debit is money out, a credit money in", () => {
    const csv = "Date,Description,Debit Amount,Credit Amount\n11/27/2026,HOME DEPOT,52.00,\n11/28/2026,DEPOSIT,,230.38\n";
    expect(parseStatementCsv(csv).map((r) => r.amountCents)).toEqual([-5200, 23038]);
  });
  it("a plain Amount column still works", () => {
    const csv = "Date,Description,Amount\n2026-11-27,Coffee,-4.50\n";
    expect(parseStatementCsv(csv)[0]).toMatchObject({ description: "Coffee", amountCents: -450 });
  });
});
