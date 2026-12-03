import { describe, expect, it } from "vitest";
import { parseStatementCsv } from "@/lib/books";

/* Books Spec P1-20 (Dec 3, 2026): pending lines, posting date and the bank's ID, only with "Bank File Details" on. */
const csv = [
  "Transaction Date,Post Date,Description,Amount,Status,Reference",
  "11/02/2026,11/03/2026,DEPOSIT,250.00,Posted,A1",
  "11/04/2026,,COFFEE SHOP,-4.50,Pending,A2",
  "11/05/2026,11/06/2026,FUEL,-40.00,Posted,A3",
].join("\n");

describe("Books Spec P1-20: bank file details", () => {
  it("off (today): every line, the first date column, no ID", () => {
    const l = parseStatementCsv(csv);
    expect(l).toHaveLength(3);
    expect(l[0]).toEqual({ lineDate: "2026-11-02", description: "DEPOSIT", amountCents: 25000 });
    expect("pendingSkipped" in l).toBe(false);
  });
  it("on: pending left out, the posting date used, the bank ID kept", () => {
    const l = parseStatementCsv(csv, true);
    expect(l.map((x) => x.description)).toEqual(["DEPOSIT (ID A1)", "FUEL (ID A3)"]);
    expect(l.map((x) => x.lineDate)).toEqual(["2026-11-03", "2026-11-06"]);
    expect(l.pendingSkipped).toBe(1);
  });
  it("on, with a file that has none of these columns: same as today", () => {
    const plain = "Date,Description,Amount\n11/02/2026,DEPOSIT,250.00\n";
    expect([...parseStatementCsv(plain, true)]).toEqual([...parseStatementCsv(plain)]);
  });
});
