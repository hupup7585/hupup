import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PAST_DAY_CLASS, isPastDay, monthsTitle, pickerStart, shiftMonthWeeks, shiftWeeks, weekDays, weekStart } from "@/lib/week-rows";

/* Abraham, Nov 28, 2026, 7:43 PM (week rows) and 7:44-7:46 PM (past days dark grey). */
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();

describe("week rows", () => {
  it("the top row is this week, Sunday to Shabbes", () => {
    expect(weekStart("2026-11-28")).toBe("2026-11-22"); // a Shabbes: its own week
    expect(weekStart("2026-11-29")).toBe("2026-11-29"); // a Sunday starts a week
    const d = weekDays("2026-11-29");
    expect(d).toHaveLength(35);
    expect(d[0]).toBe("2026-11-29");
    expect(d[34]).toBe("2027-01-02");
    expect(dow(d[6])).toBe(6);
  });
  it("one week at a time, across a month end and a year end", () => {
    expect(shiftWeeks("2026-11-29", 1)).toBe("2026-12-06");
    expect(shiftWeeks("2026-12-27", 1)).toBe("2027-01-03");
    expect(shiftWeeks("2027-01-03", -1)).toBe("2026-12-27");
    expect(shiftWeeks("2027-02-28", 1)).toBe("2027-03-07");
  });
  it("across the clock changes (Eastern time): every step is exactly 7 days, always a Sunday", () => {
    // daylight saving time starts Sunday, March 14, 2027 and ends Sunday, November 7, 2027
    expect(shiftWeeks("2027-03-07", 1)).toBe("2027-03-14");
    expect(shiftWeeks("2027-03-14", 1)).toBe("2027-03-21");
    expect(shiftWeeks("2027-11-07", -1)).toBe("2027-10-31");
    expect(shiftWeeks("2027-10-31", 1)).toBe("2027-11-07");
    let w = "2026-11-29";
    for (let i = 0; i < 120; i++) {
      const n = shiftWeeks(w, 1);
      expect(dow(n)).toBe(0);
      expect((Date.parse(`${n}T12:00:00Z`) - Date.parse(`${w}T12:00:00Z`)) / 86_400_000).toBe(7);
      w = n;
    }
  });
  it("a month at a time: the week holding the 1st of the next month", () => {
    expect(shiftMonthWeeks("2026-11-29", 1)).toBe("2026-12-27"); // Jan 1, 2027 is a Friday
    expect(shiftMonthWeeks("2026-12-27", 1)).toBe("2027-01-31"); // the top row's Saturday is in January
    expect(shiftMonthWeeks("2026-12-27", -1)).toBe("2026-11-29");
  });
  it("month names above the rows when the weeks cross months or years", () => {
    expect(monthsTitle(weekDays("2026-11-29"))).toBe("November 2026 – January 2027");
    expect(monthsTitle(weekDays("2027-01-31", 4))).toBe("January – February 2027");
    expect(monthsTitle(weekDays("2027-02-07", 3))).toBe("February 2027");
  });
  it("the date picker starts on this week, or on a chosen date's week further out", () => {
    expect(pickerStart("2026-11-29", "")).toBe("2026-11-29");
    expect(pickerStart("2026-11-29", "2026-12-15")).toBe("2026-11-29");
    expect(pickerStart("2026-11-29", "2027-03-10")).toBe("2027-03-07");
    expect(pickerStart("2026-11-29", "2026-11-01")).toBe("2026-11-29");
  });
  it("past days: dark grey with white text", () => {
    expect(PAST_DAY_CLASS).toContain("bg-[#4B5563]");
    expect(PAST_DAY_CLASS).toContain("text-white");
    expect(isPastDay("2026-11-28", "2026-11-29")).toBe(true);
    expect(isPastDay("2026-11-29", "2026-11-29")).toBe(false);
  });
  it("both pages use them", () => {
    const pick = readFileSync("src/app/admin/(app)/pos/MonthCalendar.tsx", "utf8");
    for (const x of ["data-prev-week", "data-next-week", "data-prev-month", "data-next-month", "data-this-week", "PAST_DAY_CLASS", "data-today-tag", "calendarFor(start, weeksShown * 7)", "const weeksShown = monthView ? 6 : WEEKS_SHOWN;"]) expect(pick).toContain(x);
    expect(pick).toContain("disabled={off}"); // past days can't be picked
    const cal = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    for (const x of ["data-prev-week", "data-next-week", "data-prev-month", "data-next-month", "data-this-week", "PAST_DAY_CLASS", "monthsTitle(days)"]) expect(cal).toContain(x);
    expect(cal).toContain("canBook > 0 && d >= today ?"); // a day that is over opens its bookings, never New booking
  });
});
