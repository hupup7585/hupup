import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Books item 54 (Abraham, Dec 2, 2026): holidays as a list. The business's own days with a name, date, open or closed,
 * hours and which lines; shown further ahead (12, 24 or 36 months), always in date order. Undo the last change (R6).
 * With no lines chosen (the starting value) a day closes or opens every line and bookings, exactly as before (R5).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { hoursDefaults } from "@/lib/business-hours";
import { dayInfo, lineOverrideFor, parseDayExtras } from "@/lib/jewish-calendar";
import { defaultHours, lineOpen, loadHours, type LineId } from "@/lib/hours-schedule";
import { aheadDays, holidayRows, rowFor } from "@/app/admin/(app)/holidays/data";
import { calendarRules } from "@/lib/setting-rules";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { undoLastSettingsChange } from "@/lib/undo-settings";

const S = hoursDefaults();
const open9to5 = () => {
  const data = defaultHours(S);
  for (const id of ["cs", "office"] as LineId[]) data.lines[id].schedule.days["3"] = { closed: false, windows: [{ from: "09:00", to: "17:00" }] } as never;
  return JSON.stringify(data);
};
const opens = (id: LineId, iso: string, s: typeof S) => lineOpen(loadHours(s), id, new Date(iso), s);
const WED_NOON = "2027-01-06T17:00:00Z"; // Wed Jan 6, 2027, noon ET
const WED_7PM = "2027-01-07T00:00:00Z"; // Wed Jan 6, 2027, 7 PM ET

describe("54: the business's own days", () => {
  it("starting value: no names, no lines; the old way (every line and bookings) is unchanged", () => {
    expect(SETTING_DEFAULTS.calendarDayExtras).toBe("{}");
    const s = { ...S, hoursSchedules: open9to5(), calendarOverrides: "2027-01-06 closed Staff day" };
    expect(dayInfo("2027-01-06", s).closed).toBe(true); // bookings closed
    expect(opens("cs", WED_NOON, s)).toBe(false);
    expect(opens("office", WED_NOON, s)).toBe(false);
  });

  it("closed for some lines only: those lines closed, the others and bookings as usual", () => {
    const s = { ...S, hoursSchedules: open9to5(), calendarOverrides: "2027-01-06 closed", calendarDayExtras: JSON.stringify({ "2027-01-06": { name: "Staff day", lines: ["cs"] } }) };
    expect(lineOverrideFor("2027-01-06", s)).toMatchObject({ open: false, lines: ["cs"] });
    expect(dayInfo("2027-01-06", s).closed).toBe(false); // bookings follow the calendar
    expect(opens("cs", WED_NOON, s)).toBe(false);
    expect(opens("office", WED_NOON, s)).toBe(true);
  });

  it("open with hours for some lines: those lines ring in those hours", () => {
    const s = { ...S, hoursSchedules: open9to5(), calendarOverrides: "2027-01-06 open 18:00-21:00", calendarDayExtras: JSON.stringify({ "2027-01-06": { lines: ["office"] } }) };
    expect(opens("office", WED_7PM, s)).toBe(true);
    expect(opens("office", WED_NOON, s)).toBe(false);
    expect(opens("cs", WED_7PM, s)).toBe(false); // cs keeps 9-5
    expect(opens("cs", WED_NOON, s)).toBe(true);
  });

  it("never opens a line during Shabbos: an open entry for some lines on a Shabbos stays closed", () => {
    const s = { ...S, calendarOverrides: "2027-01-09 open 10:00-20:00", calendarDayExtras: JSON.stringify({ "2027-01-09": { lines: ["office"] } }) };
    expect(opens("office", "2027-01-09T17:00:00Z", s)).toBe(false);
  });

  it("names: shown in the list (Admin only), the day is listed even without an entry; bad data is ignored", () => {
    const s = { ...S, calendarDayExtras: JSON.stringify({ "2027-02-10": { name: "  Company   trip " }, junk: 1, "2027-02-11": "x" }) };
    expect(parseDayExtras(s.calendarDayExtras)).toEqual({ "2027-02-10": { name: "Company trip" } });
    expect(parseDayExtras("not json")).toEqual({});
    expect(rowFor("2027-02-10", s)).toMatchObject({ name: "Company trip", lines: [], choice: "default" });
    expect(holidayRows("2027-02-01", 30, s, []).map((r) => r.date)).toContain("2027-02-10");
    expect(calendarRules.calendarDayExtras("[1]")).toBeTruthy();
    expect(calendarRules.calendarDayExtras("{}")).toBeNull();
  });

  it("further ahead: 12 months to start, 24 or 36 on request; always in date order", () => {
    expect(aheadDays(undefined)).toBe(366);
    expect(aheadDays("24")).toBeGreaterThan(720);
    expect(aheadDays("36")).toBeGreaterThan(1090);
    expect(aheadDays("99")).toBe(366);
    const rows = holidayRows("2026-12-02", aheadDays("36"), S, ["2029-06-01", "2027-01-06"]);
    expect(rows.some((r) => r.date >= "2029-01-01")).toBe(true);
    expect(rows.map((r) => r.date)).toEqual([...rows.map((r) => r.date)].sort());
  });
});

describe("54 / R6: undo the last change", () => {
  it("one save of two settings is undone together; nothing to undo says so", async () => {
    expect((await undoLastSettingsChange(["calendarOverrides", "calendarDayExtras"], 1, "test")).restored).toEqual([]);
    await saveSetting("calendarOverrides", "2027-01-06 closed", 1);
    await saveSetting("calendarDayExtras", JSON.stringify({ "2027-01-06": { lines: ["cs"] } }), 1);
    const r = await undoLastSettingsChange(["calendarOverrides", "calendarDayExtras"], 1, "test");
    expect(r.restored.sort()).toEqual(["calendarDayExtras", "calendarOverrides"]);
    const s = await getSettings();
    expect(s.calendarOverrides).toBe("");
    expect(s.calendarDayExtras).toBe("{}");
  });

  it("the page has the name and lines columns, the ahead links and the undo button; Owner only", () => {
    const table = readFileSync("src/app/admin/(app)/holidays/HolidayTable.tsx", "utf8");
    const page = readFileSync("src/app/admin/(app)/holidays/page.tsx", "utf8");
    const actions = readFileSync("src/app/admin/(app)/holidays/actions.ts", "utf8");
    for (const x of ["data-day-name", "data-day-lines", "data-undo-holidays"]) expect(table).toContain(x);
    expect(page).toContain("data-holidays-ahead");
    expect(actions).toMatch(/undoHolidaysAction[\s\S]*requireOwner\("[^"]+"\)/);
    expect(actions).toContain('saveSetting("calendarDayExtras"');
  });
});
