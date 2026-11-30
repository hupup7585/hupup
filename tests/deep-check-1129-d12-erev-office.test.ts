import { describe, expect, it } from "vitest";
import { hoursDefaults, officeOpenNow, todayHours } from "@/lib/business-hours";
import { bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";

/* dc0858 D-time-1: an Owner day with its own hours on Erev Shabbes (Business hours & holidays, e.g.
   "2026-12-11 open 10:00-18:00 Chanukah Friday") opens the office past candle lighting, into Shabbes. */
describe("D-time-1 Owner hours on an Erev Shabbes day", () => {
  const s = { ...hoursDefaults(), calendarOverrides: "2026-12-11 open 10:00-18:00 Chanukah Friday" };
  it("Fri Dec 11, 2026 5:30 PM ET is Shabbes (locked) but the office says open", () => {
    const at = new Date("2026-12-11T22:30:00Z"); // 5:30 PM ET
    const candles = erevCandleLighting("2026-12-11", s as never)!;
    expect(at.getTime()).toBeGreaterThan(candles.getTime());
    expect(bookingLock(at, s as never).locked).toBe(true);
    expect(officeOpenNow(at, s)).toBe(false); // before the fix: true
  });
});

import { defaultHours, lineOpen, loadHours } from "@/lib/hours-schedule";
/* dc0858 D-time-1b: a "season" Friday close is never cut at candle lighting (hours-schedule.ts `seasonal`), and the
   Hours page accepts any season time, e.g. winter 17:00. */
describe("D-time-1b season Friday close past candle lighting", () => {
  it("office line with winter close 17:00: Fri Dec 11, 2026 4:45 PM ET (after candle lighting 4:12) says open", () => {
    const base = hoursDefaults();
    const data = defaultHours(base);
    data.lines.office.schedule.fridaySeason = { winter: "17:00", summer: "18:00" };
    data.lines.office.schedule.days["5"] = { closed: false, windows: [{ from: "10:30", to: "season" }] };
    const s = { ...base, hoursSchedules: JSON.stringify({ ...data, operatorFridaySeason: true }) };
    const at = new Date("2026-12-11T21:45:00Z");
    expect(bookingLock(at, s as never).locked).toBe(true);
    expect(lineOpen(loadHours(s), "office", at, s)).toBe(false); // before the fix: true
    expect(officeOpenNow(at, s)).toBe(false); // before the fix: true
  });
});
