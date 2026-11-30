import { describe, expect, it } from "vitest";
import { quickbooksIif } from "@/lib/books-reports";

/* Deep check Nov 30 15:00 C18: the QuickBooks Desktop export booked a $1,081.25 payment ($81.25 sales tax) as $1,081.25
   of rental income; the tax goes to Sales Tax Payable (refunds too, signs reversed). Each transaction still balances. */
const entry = (kind: string, amountCents: number, taxCents: number) => ({ id: 1, entryDate: "2026-11-20", kind, amountCents, taxCents, category: kind === "income" ? "Bookings" : "Refunds", notes: null, orderId: 5, party: "Leah", personName: null }) as never;

const spl = (iif: string) => iif.split("\r\n").filter((l) => l.startsWith("SPL\t")).map((l) => l.split("\t")).map((c) => [c[3], Number(c[5])]);
const trns = (iif: string) => iif.split("\r\n").filter((l) => l.startsWith("TRNS\t")).map((l) => Number(l.split("\t")[5]));

describe("C18: sales tax is never rental income in the IIF export", () => {
  it("a payment: income without the tax, the tax to Sales Tax Payable, balanced", () => {
    const iif = quickbooksIif([entry("income", 108125, 8125)]);
    expect(spl(iif)).toEqual([["Rental Income", -1000], ["Sales Tax Payable", -81.25]]);
    expect(trns(iif)[0] + spl(iif).reduce((n, [, a]) => n + (a as number), 0)).toBeCloseTo(0);
  });
  it("a refund with tax: signs reversed, balanced", () => {
    const iif = quickbooksIif([entry("refund", 10813, 813)]);
    const rows = spl(iif);
    expect(rows.find(([a]) => a === "Sales Tax Payable")?.[1]).toBeCloseTo(8.13);
    expect(trns(iif)[0] + rows.reduce((n, [, a]) => n + (a as number), 0)).toBeCloseTo(0);
  });
  it("no tax: one split line as before", () => {
    expect(spl(quickbooksIif([entry("income", 5000, 0)]))).toEqual([["Rental Income", -50]]);
  });
});
