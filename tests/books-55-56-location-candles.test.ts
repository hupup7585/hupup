import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Books new plan (Abraham, Dec 2, 2026):
 *  55. One zmanim location used everywhere (two files had Monroe written in).
 *  56. Candle lighting: one value only (15 by setting, but 18 when the setting was blank).
 * With nothing changed in Admin every time is exactly as before (R5).
 */
import { DEFAULT_LOCATION, businessLocation, placeFrom, rememberLocation } from "@/lib/business-location";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { calendarDefaults, candleMinutes, dayInfo, erevCandleLighting } from "@/lib/jewish-calendar";
import { shabbosEnds } from "@/lib/yiddish-day";
import { hebrewDayISO } from "@/lib/dual-date";
import { mutzeDeliveryAt, rabbeinuTamAt } from "@/lib/staff-mutze";

const ny = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

describe("55: one zmanim location", () => {
  it("the starting location is Monroe / Kiryas Joel, written in one place", () => {
    expect(DEFAULT_LOCATION).toEqual({ latitude: 41.3407, longitude: -74.1679 });
    expect(SETTING_DEFAULTS.calendarLatitude).toBe("41.3407");
    expect(SETTING_DEFAULTS.calendarLongitude).toBe("-74.1679");
    expect(placeFrom({})).toEqual(DEFAULT_LOCATION);
    expect(placeFrom({ calendarLatitude: "", calendarLongitude: "-74.1" })).toEqual(DEFAULT_LOCATION);
    expect(placeFrom({ calendarLatitude: "41.2", calendarLongitude: "-74.3" })).toEqual({ latitude: 41.2, longitude: -74.3 });
  });

  it("no source file has the coordinates written in, except business-location.ts (and the form's help line)", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && !/business-location\.ts$|CalendarSettingsForm\.tsx$|config-usage\.generated|setting-rules\.ts$|config-explanations\.ts$/.test(p) && /41\.3407|74\.1679/.test(readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk("src");
    expect(hits).toEqual([]);
  });

  it("the Yiddish day names and the Hebrew date after nightfall follow the saved location; the default is unchanged", () => {
    rememberLocation({});
    const before = shabbosEnds("2026-12-05").getTime();
    expect(ny(shabbosEnds("2026-12-05"))).toBe("5:12 PM");
    expect(hebrewDayISO(new Date("2026-12-05T22:15:00Z"))).toBe("2026-12-06"); // 5:15 PM, after nightfall
    rememberLocation({ calendarLatitude: "41.8", calendarLongitude: "-74.9" }); // further west: later nightfall
    expect(shabbosEnds("2026-12-05").getTime()).toBeGreaterThan(before);
    rememberLocation({});
    expect(shabbosEnds("2026-12-05").getTime()).toBe(before);
  });

  it("closing and Mutze Shabbos delivery use the saved location", () => {
    const s = calendarDefaults();
    const west = { ...s, calendarLatitude: "41.8", calendarLongitude: "-74.9" };
    expect(ny(mutzeDeliveryAt("2026-12-05", s))).toBe("8:10 PM");
    expect(rabbeinuTamAt("2026-12-05", west).getTime()).toBeGreaterThan(rabbeinuTamAt("2026-12-05", s).getTime());
    expect(erevCandleLighting("2026-12-04", west)!.getTime()).toBeGreaterThan(erevCandleLighting("2026-12-04", s)!.getTime());
  });

  it("the Business hours & holidays form has the location fields; getSettings passes the saved location on", () => {
    const form = readFileSync("src/app/admin/(app)/settings/CalendarSettingsForm.tsx", "utf8");
    expect(form).toContain("data-zmanim-latitude");
    expect(form).toContain("data-zmanim-longitude");
    expect(readFileSync("src/lib/settings.ts", "utf8")).toContain("rememberLocation(out)");
  });
});

describe("56: candle lighting, one value", () => {
  it("blank, zero or nonsense uses the setting's starting value (15), never 18", () => {
    expect(SETTING_DEFAULTS.candleLightingMinutes).toBe("15");
    for (const v of ["", undefined, "0", "abc", "5", "61", "12.5"]) expect(candleMinutes(v)).toBe(15);
    expect(candleMinutes("20")).toBe(20);
    expect(readFileSync("src/lib/jewish-calendar.ts", "utf8")).not.toMatch(/:\s*18;/);
  });

  it("an Erev Shabbos candle lighting close is the same with the setting blank as with 15", () => {
    const s = { ...calendarDefaults(), erevShabbosClose: "candles" };
    const fifteen = dayInfo("2026-12-04", { ...s, candleLightingMinutes: "15" }).closesAt!.getTime();
    expect(dayInfo("2026-12-04", { ...s, candleLightingMinutes: "" }).closesAt!.getTime()).toBe(fifteen);
  });
});
