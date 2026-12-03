import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { backupDue, backupDueHow } from "@/lib/job-settings";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

// Daily run at 9:00 AM UTC (5:00 AM New York in winter)
const at = (iso: string) => new Date(`${iso}T09:00:00Z`);
const restDays = (days: string[]) => (d: Date) => days.includes(d.toISOString().slice(0, 10));

describe("weekly backup never goes out on Shabbos or Yom Tov (audit Dec 2, 2026)", () => {
  it("is sent on the chosen day when it is an open day (as today)", () => {
    expect(backupDue(at("2026-12-06"), "Sunday", restDays(["2026-12-05"]))).toBe(true); // Sunday
    expect(backupDue(at("2026-12-07"), "Sunday", restDays(["2026-12-05"]))).toBe(false); // Monday
  });
  it("a Saturday backup day waits for Sunday", () => {
    const rest = restDays(["2026-12-05"]);
    expect(backupDue(at("2026-12-05"), "Saturday", rest)).toBe(false);
    expect(backupDue(at("2026-12-06"), "Saturday", rest)).toBe(true);
    expect(backupDue(at("2026-12-07"), "Saturday", rest)).toBe(false); // only once
  });
  it("Shabbos then two days of Yom Tov: sent on the first open day", () => {
    const rest = restDays(["2027-05-08", "2027-05-09", "2027-05-10"]);
    expect(backupDue(at("2027-05-09"), "Saturday", rest)).toBe(false);
    expect(backupDue(at("2027-05-10"), "Saturday", rest)).toBe(false);
    expect(backupDue(at("2027-05-11"), "Saturday", rest)).toBe(true);
  });
  it("the cron route uses it", () => {
    const src = readFileSync("src/app/api/cron/release-holds/route.ts", "utf8");
    expect(src).toMatch(/backupDueHow\(how, now, want/);
    expect(src).toMatch(/restNow/);
  });
  it("O23: weekly stays the default (Abraham, item 70); daily runs every open day, never on Shabbos or Yom Tov", () => {
    expect(SETTING_DEFAULTS.backupHowOften).toBe("weekly");
    expect(configDef("backupHowOften")).toMatchObject({ mode: "edit", type: "choice", choices: ["weekly", "daily"] });
    const rest = restDays(["2026-12-05"]);
    for (const day of ["2026-12-06", "2026-12-07", "2026-12-08"]) expect(backupDueHow("weekly", at(day), "Sunday", rest)).toBe(backupDue(at(day), "Sunday", rest));
    expect(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-04"].map((d) => backupDueHow("daily", at(d), "Sunday", rest))).toEqual([true, true, true, true]);
    expect(backupDueHow("daily", at("2026-12-05"), "Sunday", rest)).toBe(false);
    const src = readFileSync("src/app/api/cron/release-holds/route.ts", "utf8");
    expect(src).toMatch(/Hup Up Attractions: \$\{period\} backup/);
  });
});
