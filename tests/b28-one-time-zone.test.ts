import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Deep check Nov 30, 11:58, B28 (unclaimed; claimed by the Admin session): the business time zone was set in two places,
 * dates.ts (BUSINESS_TIMEZONE, else New York) and jewish-calendar.ts (always New York). A stray BUSINESS_TIMEZONE would
 * have put dates and the Shabbos / Yom Tov times in different zones. Now one fixed value (Monroe, NY), read everywhere
 * outside the phone flow; flow.ts's one line is posted for the main session (its file).
 */
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));

describe("B28: one business time zone", () => {
  it("dates and the Jewish calendar use the same zone, even when BUSINESS_TIMEZONE is set", async () => {
    process.env.BUSINESS_TIMEZONE = "America/Los_Angeles";
    const { TZ, todayISO } = await import("@/lib/dates");
    const { TIME_ZONE } = await import("@/lib/jewish-calendar");
    expect(TZ).toBe("America/New_York");
    expect(TIME_ZONE).toBe(TZ);
    // 11:30 PM in New York is already the next day in UTC: the business date stays the New York date
    expect(todayISO(new Date("2026-12-02T04:30:00Z"))).toBe("2026-12-01");
    delete process.env.BUSINESS_TIMEZONE;
  });

  it("no file outside the phone flow reads BUSINESS_TIMEZONE for its own zone any more", () => {
    const left = files("src").filter((f) => !f.startsWith("src/lib/ivr/") && /process\.env\.BUSINESS_TIMEZONE\s*\|\|/.test(readFileSync(f, "utf8")));
    expect(left).toEqual([]);
  });
});
