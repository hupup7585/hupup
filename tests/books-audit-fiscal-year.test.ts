import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { datePresets, periodKey, pnl } from "@/lib/books-reports";
import { fiscalStartMonth } from "@/lib/books-settings";

/* Books audit Dec 2, 2026: the fiscal year start (Bookkeeping, Ledger setup) says yearly reports use it, but "Year to
   date", "Last year", "This quarter", the Overview's year and the yearly and quarterly totals all ran January to
   December. January, or nothing set, is exactly as before. */
const preset = (today: string, start?: number) => Object.fromEntries(datePresets(today, start).map((p) => [p.key, [p.from, p.to]]));

describe("nothing set or January: as before", () => {
  it("reads as January", () => {
    for (const v of ["", undefined, "0", "13", "abc", "1"]) expect(fiscalStartMonth({ glFiscalYearStartMonth: v })).toBe(1);
    expect(fiscalStartMonth({ glFiscalYearStartMonth: "7" })).toBe(7);
  });
  it("same presets and period names as before", () => {
    expect(preset("2027-05-14")).toEqual(preset("2027-05-14", 1));
    expect(preset("2027-05-14", 1)).toMatchObject({ quarter: ["2027-04-01", "2027-06-30"], ytd: ["2027-01-01", "2027-05-14"], "last-year": ["2026-01-01", "2026-12-31"] });
    expect(periodKey("2027-05-14", "year")).toBe("2027");
    expect(periodKey("2027-05-14", "quarter")).toBe("2027 Q2");
    expect(periodKey("2027-05-14", "month")).toBe("2027-05");
  });
});

describe("a year starting in July", () => {
  it("presets: this quarter, year to date and last year follow it", () => {
    expect(preset("2027-05-14", 7)).toMatchObject({ quarter: ["2027-04-01", "2027-06-30"], ytd: ["2026-07-01", "2027-05-14"], "last-year": ["2025-07-01", "2026-06-30"] });
    expect(preset("2027-08-02", 7)).toMatchObject({ quarter: ["2027-07-01", "2027-09-30"], ytd: ["2027-07-01", "2027-08-02"], "last-year": ["2026-07-01", "2027-06-30"] });
  });
  it("totals: a December profit counts in the year July to June (the setting's own example)", () => {
    expect(periodKey("2027-12-20", "year", 7)).toBe("2027-28");
    expect(periodKey("2028-06-30", "year", 7)).toBe("2027-28");
    expect(periodKey("2027-07-01", "quarter", 7)).toBe("2027-28 Q1");
    expect(periodKey("2028-01-05", "quarter", 7)).toBe("2027-28 Q3");
    const e = (d: string, c: number) => ({ id: 1, entryDate: d, kind: "income", amountCents: c, rentalCents: c, deliveryCents: 0, servicesCents: 0, taxCents: 0, tipCents: 0, category: "Bookings" }) as never;
    expect(pnl([e("2027-06-30", 100), e("2027-07-01", 200), e("2028-06-30", 300)], "year", 7).map((r) => [r.period, r.totalIncome])).toEqual([["2026-27", 100], ["2027-28", 500]]);
  });
  it("a February start: the year runs February to January", () => {
    expect(preset("2027-01-20", 2)).toMatchObject({ ytd: ["2026-02-01", "2027-01-20"], "last-year": ["2025-02-01", "2026-01-31"], quarter: ["2026-11-01", "2027-01-31"] });
  });
});

describe("in Admin", () => {
  it("the Bookkeeping page and the report download use it", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain("datePresets(todayISO(), start)");
    expect(page).toContain("pnl(entries, group, await fiscalStart())");
    expect(readFileSync("src/lib/books-reports.ts", "utf8")).toContain("pnl(entries, group, await fiscalStart())");
  });
});
