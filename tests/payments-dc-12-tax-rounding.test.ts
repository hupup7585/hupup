import { describe, expect, it } from "vitest";
import { roundTaxPerBooking, taxOn, taxRoundingOf, totalsWithFee } from "@/lib/pricing";

/* Payments deep check (Dec 2, 2026) item 12: sales tax on a booking of several days, rounded per day (today, the
   default) or once per booking (Admin taxRounding). 8.125% and zone rates; tax exempt stays $0. */
const s = { salesTaxPercent: "8.125" } as never;

describe("tax rounding per day or per booking", () => {
  it("the default is per day: exactly today's amounts", () => {
    expect(taxRoundingOf({})).toBe("perDay");
    expect(taxRoundingOf({ taxRounding: "bogus" })).toBe("perDay");
    const days = [3333, 3333, 3333].map((c) => totalsWithFee(c, "kj", 0, s));
    expect(days.map((d) => d.taxCents)).toEqual([271, 271, 271]); // $2.708 each, rounded up
  });

  it("3 days of $33.33 at 8.125%: per day $8.13 tax, per booking $8.12; the last day takes the cent", () => {
    const days = [3333, 3333, 3333].map((c) => totalsWithFee(c, "kj", 0, s));
    const one = roundTaxPerBooking(days);
    expect(one.reduce((n, d) => n + d.taxCents, 0)).toBe(taxOn(9999, "8.125"));
    expect(taxOn(9999, "8.125")).toBe(812);
    expect(one.map((d) => d.taxCents)).toEqual([271, 271, 270]);
    expect(one[2].totalCents).toBe(days[2].totalCents - 1);
    expect(days.map((d) => d.taxCents)).toEqual([271, 271, 271]); // the input is not changed
  });

  it("one day, different rates or a tax-exempt booking: unchanged", () => {
    const d1 = [totalsWithFee(3333, "kj", 1000, s)];
    expect(roundTaxPerBooking(d1)).toEqual(d1);
    const mixed = [totalsWithFee(3333, "kj", 0, s), totalsWithFee(3333, "kj", 0, { salesTaxPercent: "8.375" } as never)];
    expect(roundTaxPerBooking(mixed)).toEqual(mixed);
    const exempt = [3333, 3333].map((c) => totalsWithFee(c, "kj", 0, { salesTaxPercent: "0" } as never));
    expect(roundTaxPerBooking(exempt).map((d) => d.taxCents)).toEqual([0, 0]);
  });
});
