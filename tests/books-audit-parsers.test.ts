import { describe, expect, it } from "vitest";
import { parseBudget } from "@/lib/books-budget-parse";
import { findDate, parseReceiptText } from "@/lib/books-receipt-text-parse";

/* Books deep audit (Dec 4, 2026): direct tests for the two pure readers (budget lines, receipt text). */
describe("budget lines (Books Spec P5-6)", () => {
  it("reads Category = amount, with a dollar sign and commas; blank lines skipped", () => {
    expect(parseBudget("Fuel = 400.00\n\nRepairs = $1,250\n")).toEqual({ lines: [{ category: "Fuel", cents: 40000 }, { category: "Repairs", cents: 125000 }], error: null });
  });
  it("refuses a line it cannot read and the same category twice (any capitals)", () => {
    expect(parseBudget("Fuel 400").error).toMatch(/Category = amount/);
    expect(parseBudget("Fuel = 1\nfuel = 2").error).toMatch(/listed twice/);
    expect(parseBudget("Fuel = 4.555").error).toBeTruthy();
  });
  it("empty: no lines and no error", () => {
    expect(parseBudget("")).toEqual({ lines: [], error: null });
  });
});

describe("receipt text reader (Books Spec P2-47)", () => {
  it("finds the store, the date, the total (not the subtotal) and the tax", () => {
    const r = parseReceiptText("RECEIPT\nMonroe Hardware\n12 Main St\n(845) 555-0100\n11/28/2026\nRope 10.00\nSubtotal 20.00\nSales Tax 1.63\nTotal 21.63\nThank you");
    expect(r).toEqual({ vendor: "Monroe Hardware", date: "2026-11-28", totalCents: 2163, taxCents: 163 });
  });
  it("no total line: the largest amount; a tax of the whole total or more is dropped", () => {
    expect(parseReceiptText("Gas Station\n5.00\n42.10").totalCents).toBe(4210);
    expect(parseReceiptText("Shop\nTax 50.00\nTotal 50.00").taxCents).toBeNull();
  });
  it("a Tax ID or tax exempt line is not the tax", () => {
    expect(parseReceiptText("Shop\nTax ID 12.34\nTotal 99.00").taxCents).toBeNull();
  });
  it("never keeps a card number as the store", () => {
    expect(parseReceiptText("4111 1111 1111 1111 card\nTotal 5.00").vendor).toBeNull();
  });
  it("dates: ISO, month first, month names; an impossible date is skipped", () => {
    expect(findDate("2026-12-01")).toBe("2026-12-01");
    expect(findDate("12/01/26")).toBe("2026-12-01");
    expect(findDate("Dec 1, 2026")).toBe("2026-12-01");
    expect(findDate("13/45/2026 then 02/03/2026")).toBe("2026-02-03");
    expect(findDate("2026-02-30")).toBeNull();
    expect(findDate("no date here")).toBeNull();
  });
  it("empty text: nothing found", () => {
    expect(parseReceiptText("")).toEqual({ vendor: null, date: null, totalCents: null, taxCents: null });
  });
});
