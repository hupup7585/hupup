import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hoursDefaults } from "@/lib/business-hours";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { calendarRules } from "@/lib/setting-rules";
import { defaultHours, lineOpen, loadHours, parseDateOverrides, type LineId } from "@/lib/hours-schedule";

/*
 * Books item 53 (Abraham, Dec 2, 2026): always-closed days on the Hours page. Shabbos and Yom Tov stay locked (shown,
 * no switch). Purim, Tisha B'Av and Mutze Shabbos are switches. With nothing changed every line is exactly as before:
 * Purim and Tisha B'Av closed, Mutze Shabbos by each line's own hours (R5).
 */
const S = hoursDefaults();
const opens = (id: LineId, iso: string, s: typeof S) => lineOpen(loadHours(s), id, new Date(iso), s);
const withOffice = (extra: Partial<typeof S>, dates: string) => {
  const data = defaultHours(S);
  data.lines.office.schedule.overrides = parseDateOverrides(dates).list;
  data.lines.office.schedule.days["6"] = { closed: false, windows: [{ from: "19:00", to: "23:00" }] } as never;
  data.lines.office.schedule.days["2"] = { closed: false, windows: [{ from: "09:00", to: "17:00" }] } as never;
  data.lines.office.schedule.days["4"] = { closed: false, windows: [{ from: "09:00", to: "17:00" }] } as never;
  return { ...S, ...extra, hoursSchedules: JSON.stringify(data) };
};

describe("53: the switches and their starting values", () => {
  it("Purim and Tisha B'Av start closed, Mutze Shabbos starts by each line's hours; yes / no only", () => {
    expect(SETTING_DEFAULTS.closePurim).toBe("yes");
    expect(SETTING_DEFAULTS.closeTishaBav).toBe("yes");
    expect(SETTING_DEFAULTS.closeMutzeShabbos).toBe("no");
    expect(calendarRules.closeMutzeShabbos("maybe")).toBeTruthy();
    expect(calendarRules.closeMutzeShabbos("yes")).toBeNull();
  });
});

describe("53: Purim and Tisha B'Av", () => {
  const purimNoon = "2027-03-23T16:00:00Z"; // Tue Mar 23, 2027, noon ET
  const tishaNoon = "2027-08-12T16:00:00Z"; // Thu Aug 12, 2027, noon ET
  it("switch on (the starting value): every line closed, as before", () => {
    const s = withOffice({}, "");
    expect(opens("office", purimNoon, s)).toBe(false);
    expect(opens("office", tishaNoon, s)).toBe(false);
    expect(opens("office", "2027-03-30T16:00:00Z", s)).toBe(true); // the Tuesday after: open
  });
  it("switch off: the line follows its own hours", () => {
    expect(opens("office", purimNoon, withOffice({ closePurim: "no" }, ""))).toBe(true);
    expect(opens("office", tishaNoon, withOffice({ closeTishaBav: "no" }, ""))).toBe(true);
    expect(opens("office", tishaNoon, withOffice({ closePurim: "no" }, ""))).toBe(false); // each switch alone
  });
});

describe("53: Mutze Shabbos", () => {
  const satNight = "2026-12-06T02:00:00Z"; // Sat Dec 5, 2026, 9 PM ET
  it("off (the starting value): the line's own Mutze Shabbos hours, as before", () => {
    expect(opens("office", satNight, withOffice({}, ""))).toBe(true);
  });
  it("on: every line closed on Mutze Shabbos and on the evening after a Yom Tov", () => {
    const s = withOffice({ closeMutzeShabbos: "yes" }, "");
    expect(opens("office", satNight, s)).toBe(false);
    for (const id of ["cs", "operator", "delivery", "office"] as LineId[]) expect(opens(id, satNight, s)).toBe(false);
    expect(opens("office", "2027-10-12T01:00:00Z", s)).toBe(false); // 9 PM after Yom Kippur 2027
    expect(opens("office", "2026-12-07T16:00:00Z", withOffice({ closeMutzeShabbos: "yes" }, "2026-12-07 09:00-17:00"))).toBe(true); // Monday unaffected
  });
});

describe("53: the Hours page", () => {
  const page = readFileSync("src/app/admin/(app)/hours/page.tsx", "utf8");
  const actions = readFileSync("src/app/admin/(app)/hours/actions.ts", "utf8");
  it("Shabbos and Yom Tov are shown locked; three switches with a sentence each; undo; Owner only and logged", () => {
    expect(page).toContain("data-always-closed-days");
    expect(page).toContain('locked("Shabbos")');
    expect(page).toContain('locked("Yom Tov")');
    for (const k of ["closePurim", "closeTishaBav", "closeMutzeShabbos"]) expect(page).toContain(`sw("${k}"`);
    expect(page).toContain("data-undo-always-closed");
    expect(actions).toMatch(/saveAlwaysClosedAction[\s\S]*requireOwner\("[^"]+"\)[\s\S]*auditLog/);
    expect(actions).toMatch(/undoAlwaysClosedAction[\s\S]*requireOwner\("[^"]+"\)[\s\S]*undoLastSettingsChange/);
    expect(actions).not.toMatch(/^export const/m); // a "use server" file exports async functions only
  });
});
