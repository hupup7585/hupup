import { describe, expect, it } from "vitest";
import { calendarDefaults } from "@/lib/jewish-calendar";
import { parseHolidayEveHours, scheduleOpenNow, type Schedule } from "@/lib/hours-schedule";

/* Books deep check BK-10 (Dec 3, 2026): the evening before a closed Purim or Tisha B'Av. As today: the normal evening
   hours, closed from midnight; closed from sunset; or own hours. Purim 2027 is Tuesday, March 23 (it starts Monday
   evening, March 22); Tisha B'Av 2027 is Thursday, August 12 (it starts Wednesday evening, August 11). */
const open = (days: Record<string, string>) =>
  ({ days: Object.fromEntries(["0", "1", "2", "3", "4", "5", "6"].map((d) => [d, { closed: false, windows: [{ from: "09:00", to: days[d] ?? "22:00" }] }])), overrides: [], cholHamoed: { same: true, windows: [] }, chanukah: { same: true, windows: [] } }) as unknown as Schedule;
const at = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00-04:00`);
const S = (extra: Record<string, string> = {}) => ({ ...calendarDefaults(), calendarEnabled: "yes", closePurim: "yes", closeTishaBav: "yes", ...extra }) as never;

describe("the evening before Purim and Tisha B'Av", () => {
  const sch = open({});
  it("as today: open that evening, closed on the day", () => {
    expect(scheduleOpenNow(sch, new Date("2027-03-22T20:00:00-04:00"), S())).toBe(true);
    expect(scheduleOpenNow(sch, at("2027-08-11", "21:00"), S())).toBe(true);
    expect(scheduleOpenNow(sch, new Date("2027-03-23T12:00:00-04:00"), S())).toBe(false);
  });
  it("closed from sunset", () => {
    expect(scheduleOpenNow(sch, new Date("2027-03-22T12:00:00-04:00"), S({ holidayEveBefore: "closedAtSunset" }))).toBe(true);
    expect(scheduleOpenNow(sch, new Date("2027-03-22T20:30:00-04:00"), S({ holidayEveBefore: "closedAtSunset" }))).toBe(false);
    expect(scheduleOpenNow(sch, at("2027-08-11", "21:00"), S({ holidayEveBefore: "closedAtSunset" }))).toBe(false);
    // a normal Monday evening is untouched
    expect(scheduleOpenNow(sch, new Date("2027-03-15T20:30:00-04:00"), S({ holidayEveBefore: "closedAtSunset" }))).toBe(true);
    // the switch for that day off: as today
    expect(scheduleOpenNow(sch, new Date("2027-03-22T20:30:00-04:00"), S({ holidayEveBefore: "closedAtSunset", closePurim: "no" }))).toBe(true);
  });
  it("own hours", () => {
    const s = S({ holidayEveBefore: "ownHours", holidayEveHours: "Purim: 20:00-21:00\nTisha B'Av: closed" });
    expect(scheduleOpenNow(sch, new Date("2027-03-22T20:30:00-04:00"), s)).toBe(true);
    expect(scheduleOpenNow(sch, new Date("2027-03-22T21:30:00-04:00"), s)).toBe(false);
    expect(scheduleOpenNow(sch, at("2027-08-11", "21:00"), s)).toBe(false);
    expect(scheduleOpenNow(sch, at("2027-08-11", "12:00"), s)).toBe(true);
  });
  it("reading own hours", () => {
    expect(parseHolidayEveHours("")).toEqual({});
    expect(parseHolidayEveHours("tisha bav: 19:00-20:30")).toEqual({ tishaBav: [{ from: "19:00", to: "20:30" }] });
    for (const bad of ["Purim 19:00-21:00", "Purim: 21:00-19:00", "Chanukah: closed"]) expect(parseHolidayEveHours(bad)).toBeNull();
  });
});
