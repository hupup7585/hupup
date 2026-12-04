import { describe, expect, it } from "vitest";

/* A47 (Complete Rental System checklist p.24): staff shift reminder texts. Off (0 minutes). Once a day per worker, only
   on days they work, never on Shabbos or Yom Tov. Staff words only. */
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { checkShiftLines, parseShiftLines, parseStart } from "@/lib/shift-lines";
import { dueShiftReminders, nextShiftWake, restWake, shiftReminderMinutes, shiftText } from "@/lib/shift-reminders";

const LINES = "Yossi | 845-555-0101 | 8:00 AM\nMoshe | (845) 555-0102 | 14:30";
const on = { shiftReminderMinutes: "60", shiftReminderLines: LINES };
const at = (eastern: string) => new Date(`${eastern}-05:00`); // December: Eastern = UTC-5
const all = { alreadySent: new Set<string>(), worksToday: () => true, rest: false };

describe("A47: shift reminder texts", () => {
  it("Off to start", () => {
    expect(SETTING_DEFAULTS.shiftReminderMinutes).toBe("0");
    expect(SETTING_DEFAULTS.shiftReminderLines).toBe("");
    expect(shiftReminderMinutes(SETTING_DEFAULTS as never)).toBe(0);
    expect(dueShiftReminders({ ...SETTING_DEFAULTS, shiftReminderLines: LINES } as never, at("2026-12-03T07:30:00"), all)).toEqual([]);
    expect(nextShiftWake(SETTING_DEFAULTS as never, new Date())).toBeNull();
  });

  it("reads the list; a wrong line is refused in Admin", () => {
    expect(parseStart("8:00 AM")).toBe(480);
    expect(parseStart("12:15 pm")).toBe(735);
    expect(parseStart("12 am")).toBe(0);
    expect(parseStart("25:00")).toBeNull();
    expect(parseShiftLines(LINES).lines).toEqual([
      { name: "Yossi", phone: "+18455550101", start: 480 },
      { name: "Moshe", phone: "+18455550102", start: 870 },
    ]);
    expect(checkShiftLines("Yossi 8am")).toMatch(/Name \| phone \| start time/);
    expect(checkShiftLines(LINES)).toBeNull();
    expect(validateConfig(configDef("shiftReminderLines")!, "just a name")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("shiftReminderLines")!, LINES)).toMatchObject({ ok: true });
  });

  it("due inside the window before the start, once a day, only on working days, never on Shabbos", () => {
    expect(dueShiftReminders(on, at("2026-12-03T06:59:00"), all)).toEqual([]);
    expect(dueShiftReminders(on, at("2026-12-03T07:00:00"), all)).toEqual([{ key: "yossi|+18455550101|2026-12-03", to: "+18455550101", body: "Hup Up Attractions: a reminder, your shift starts today at 8:00 AM." }]);
    expect(dueShiftReminders(on, at("2026-12-03T08:00:00"), all)).toEqual([]); // the shift started: too late
    expect(dueShiftReminders(on, at("2026-12-03T07:30:00"), { ...all, alreadySent: new Set(["yossi|+18455550101|2026-12-03"]) })).toEqual([]);
    expect(dueShiftReminders(on, at("2026-12-03T07:30:00"), { ...all, worksToday: (n) => n !== "Yossi" })).toEqual([]);
    expect(dueShiftReminders(on, at("2026-12-03T07:30:00"), { ...all, rest: true })).toEqual([]);
    expect(dueShiftReminders(on, at("2026-12-03T14:00:00"), all).map((r) => r.body)).toEqual([shiftText(870)]);
    expect(shiftText(870)).toBe("Hup Up Attractions: a reminder, your shift starts today at 2:30 PM.");
  });

  it("audit Dec 4: two workers with the same name each get their own reminder", () => {
    const two = { ...on, shiftReminderLines: "Yossi | 845-555-0101 | 8:00 AM\nYossi | 845-555-0103 | 8:00 AM" };
    const due = dueShiftReminders(two, at("2026-12-03T07:30:00"), all);
    expect(due.map((r) => r.to)).toEqual(["+18455550101", "+18455550103"]);
    expect(dueShiftReminders(two, at("2026-12-03T07:30:00"), { ...all, alreadySent: new Set([due[0].key]) }).map((r) => r.to)).toEqual(["+18455550103"]);
  });

  it("audit Dec 4: the words are editable in Admin; empty or without {time} = the built-in words", () => {
    expect(SETTING_DEFAULTS.shiftReminderWords).toBe("");
    expect(shiftText(480, "Shift at {time}, see you!")).toBe("Shift at 8:00 AM, see you!");
    expect(shiftText(480, "no time here")).toBe(shiftText(480));
    expect(dueShiftReminders({ ...on, shiftReminderWords: "Yossi, {time} today." }, at("2026-12-03T07:30:00"), all)[0].body).toBe("Yossi, 8:00 AM today.");
    expect(validateConfig(configDef("shiftReminderWords")!, "no time here")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("shiftReminderWords")!, "Shift at {time}")).toMatchObject({ ok: true });
  });

  it("audit Dec 4 (Other): a reminder held by Shabbos wakes the job when Shabbos ends, while the shift is still ahead", () => {
    const sat = at("2026-12-05T13:45:00"); // Moshe starts 2:30 PM; due from 1:30 PM
    const ends = at("2026-12-05T14:00:00");
    expect(restWake(on, sat, { ...all, rest: true, opensAt: ends })).toEqual(ends);
    expect(restWake(on, sat, { ...all, rest: true, opensAt: null })).toEqual(new Date(sat.getTime() + 15 * 60_000));
    expect(restWake(on, sat, { ...all, rest: false, opensAt: ends })).toBeNull(); // not Shabbos: the usual timer
    expect(restWake(on, at("2026-12-05T11:00:00"), { ...all, rest: true, opensAt: ends })).toBeNull(); // nothing due yet
    expect(restWake(on, sat, { ...all, rest: true, opensAt: ends, worksToday: () => false })).toBeNull();
    // after Shabbos, inside the window: sent
    expect(dueShiftReminders(on, ends, all).map((r) => r.to)).toEqual(["+18455550102"]);
    const src = readFileSync("src/lib/shift-reminders.ts", "utf8");
    expect(src).toContain('if (after) await armWake("shift-reminders", after, { earliest: true });');
  });

  it("the wake timer: the next reminder today, else the first one tomorrow", () => {
    expect(nextShiftWake(on, at("2026-12-03T06:00:00"))?.toISOString()).toBe("2026-12-03T12:00:00.000Z"); // 7:00 AM
    expect(nextShiftWake(on, at("2026-12-03T09:00:00"))?.toISOString()).toBe("2026-12-03T18:30:00.000Z"); // 1:30 PM
    expect(nextShiftWake(on, at("2026-12-03T15:00:00"))?.toISOString()).toBe("2026-12-04T12:00:00.000Z"); // tomorrow 7:00 AM
  });

  it("the jobs: sent when due, the 3-hourly run sets the next time; never twice (a history row per worker and day)", () => {
    const cron = readFileSync("src/app/api/cron/frequent/route.ts", "utf8");
    expect(cron).toContain('wakeDue("shift-reminders")');
    expect(cron).toContain("Staff shift reminder texts (every 3 hours)");
    const job = readFileSync("src/lib/shift-reminders.ts", "utf8");
    expect(job).toContain('action: "staff.shift_reminder"');
  });
});
