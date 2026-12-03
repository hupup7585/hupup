import { describe, expect, it } from "vitest";
import { calendarDefaults, chatzosOn } from "@/lib/jewish-calendar";
import { defaultHours, officeLines, parseWindows, scheduleOpenNow, OPERATOR_FRIDAY_SEASON, type Schedule } from "@/lib/hours-schedule";

/* WB-40 (deep check website, Dec 2, 2026): the website/office Friday close is already a choice in Admin > Hours >
   Website and office hours, Friday row: (a) today's saved value, (b) Chatzos like customer service, (c) Season closing
   3 PM winter / 4 PM summer, (d) its own time. Checked on Friday, December 4, 2026. */
const s = calendarDefaults();
const office = (): Schedule => defaultHours(s as never).lines.office.schedule;
const withFriday = (fri: string, season = false): Schedule => {
  const o = office();
  const ws = parseWindows(fri, true, season)!;
  return { ...o, ...(season ? { fridaySeason: { ...OPERATOR_FRIDAY_SEASON } } : {}), days: { ...o.days, "5": { ...o.days["5"], windows: ws } as never } };
};
const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00-05:00`);

describe("WB-40: website/office Friday close, Friday December 4, 2026", () => {
  const chatzos = chatzosOn("2026-12-04", s);
  it("(a) today: open in the morning, closed after Chatzos", () => {
    expect(scheduleOpenNow(office(), at("10:45"), s)).toBe(true);
    expect(scheduleOpenNow(office(), new Date(chatzos.getTime() + 60_000), s)).toBe(false);
  });
  it("(b) Chatzos, the same as customer service", () => {
    const sch = withFriday("10:30-Chatzos");
    expect(scheduleOpenNow(sch, new Date(chatzos.getTime() - 60_000), s)).toBe(true);
    expect(scheduleOpenNow(sch, new Date(chatzos.getTime() + 60_000), s)).toBe(false);
  });
  it("(c) Season closing: 3 PM in winter", () => {
    const sch = withFriday("10:30-Season closing", true);
    expect(scheduleOpenNow(sch, at("14:30"), s)).toBe(true);
    expect(scheduleOpenNow(sch, at("15:01"), s)).toBe(false);
    expect(officeLines(sch, at("09:00")).join(" ")).toMatch(/Friday: .*3/);
  });
  it("(d) its own time, never past Chatzos", () => {
    const sch = withFriday("10:30-11:00");
    expect(scheduleOpenNow(sch, at("10:45"), s)).toBe(true);
    expect(scheduleOpenNow(sch, at("11:05"), s)).toBe(false);
  });
});
