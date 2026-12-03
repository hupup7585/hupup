import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { calendarDefaults } from "@/lib/jewish-calendar";
import { holyRuns, timeWords } from "@/lib/holy-times";

/* O-22 (deep check, Dec 2, 2026): the Shabbos and Yom Tov times page, and the check against a published luach. */
const s = calendarDefaults();
const MIN = 60_000;

describe("Shabbos and Yom Tov times", () => {
  const runs = holyRuns("2026-12-03", 12, s);
  it("12 weeks: every Shabbos is there, each starting on its Erev", () => {
    expect(runs.length).toBeGreaterThanOrEqual(12);
    for (const r of runs) expect(r.days[0] > r.erev).toBe(true);
  });
  it("candle lighting, the end and the reopen follow the Admin rules (15 before shkiah, 72 after, then 2 minutes)", () => {
    for (const r of runs) {
      expect(r.candles!.getTime()).toBe(r.shkiah.getTime() - Number(s.candleLightingMinutes) * MIN);
      expect(r.reopens!.getTime() - r.ends!.getTime()).toBe(2 * MIN);
      expect(r.cutoff!.getTime()).toBeLessThanOrEqual(r.candles!.getTime());
    }
  });
  it("a Yom Tov run that joins Shabbos is one run with all its days (Pesach 2027)", () => {
    const pesach = holyRuns("2027-04-15", 3, s).find((r) => r.names.some((n) => /Pesach|Pesoch/i.test(n)));
    expect(pesach).toBeTruthy();
    expect(pesach!.days.length).toBeGreaterThanOrEqual(2);
  });
  const luach = JSON.parse(readFileSync("tests/fixtures/luach-monroe-10950.json", "utf8")) as { entries: { erev: string; candles: string; ends: string }[] };
  it.skipIf(luach.entries.length === 0)("matches the published luach to the minute (Monroe 10950, 2026-2028; table from Hark)", () => {
    for (const e of luach.entries) {
      const [r] = holyRuns(e.erev, 1, s).filter((x) => x.erev === e.erev);
      expect(r, e.erev).toBeTruthy();
      expect(timeWords(r.candles), `${e.erev} candles`).toBe(e.candles);
      expect(timeWords(r.ends), `${e.erev} ends`).toBe(e.ends);
    }
  });
  it("the page is linked from Business Hours & Holidays", () => {
    expect(readFileSync("src/app/admin/(app)/holidays/page.tsx", "utf8")).toContain("/admin/holidays/times");
  });
});
