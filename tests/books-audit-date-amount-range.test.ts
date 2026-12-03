import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/books";

/* Books audit (Dec 3, 2026): a Books date must be a real calendar date from 2000 to 2099; a typo year is refused. */
describe("Books dates", () => {
  it("real dates in range pass", () => {
    expect(isoDate("2026-12-03")).toBe("2026-12-03");
    expect(isoDate("2000-01-01")).toBe("2000-01-01");
    expect(isoDate("2099-12-31")).toBe("2099-12-31");
  });
  it("typo years and impossible dates are refused", () => {
    expect(isoDate("0202-12-03")).toBeNull();
    expect(isoDate("2206-12-03")).toBeNull();
    expect(isoDate("1999-12-31")).toBeNull();
    expect(isoDate("2027-02-31")).toBeNull();
    expect(isoDate("12/03/2026")).toBeNull();
  });
});

import { BOOKS_MAX_CENTS, parseMoney } from "@/lib/books";

describe("Books amounts", () => {
  it("up to $10,000,000 is accepted; more is asked again (it would overflow the database)", () => {
    expect(parseMoney("$1,234.56")).toBe(123456);
    expect(parseMoney("10,000,000.00")).toBe(BOOKS_MAX_CENTS);
    expect(parseMoney("-250.00")).toBe(-25000);
    expect(parseMoney("10000000.01")).toBeNull();
    expect(parseMoney("30000000")).toBeNull();
    expect(parseMoney("-30000000")).toBeNull();
  });
});
