import { describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:53 AM ET (final): the evening after a weekday Yom Tov ends is treated exactly like the
 * evening after Shabbos for customer service: the same open / closed rule and the same hours (Saturday night's). Test: a
 * Yom Tov ending on a Tuesday night behaves like a regular Saturday night.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { getSettings } from "@/lib/settings";
import { addDaysISO, bookingLock, isShabbosOrYomTov, kinds } from "@/lib/jewish-calendar";
import { effectiveLine, loadHours, scheduleOpenNow, type Schedule } from "@/lib/hours-schedule";

/** A Yom Tov whose last day is a Tuesday (the next day a weekday, not Yom Tov). */
function tuesdayYomTovEnd(): string {
  for (let d = "2026-01-01"; d < "2032-01-01"; d = addDaysISO(d, 1)) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 2) continue;
    if (kinds(d).kinds.has("yomtov") && !isShabbosOrYomTov(addDaysISO(d, 1))) return d;
  }
  throw new Error("no Tuesday Yom Tov end found");
}
/** That date's clock time hh:mm Eastern as a Date (EST/EDT worked out from the date itself). */
function at(iso: string, hhmm: string): Date {
  for (const off of ["-05:00", "-04:00"]) {
    const t = new Date(`${iso}T${hhmm}:00${off}`);
    if (t.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) === hhmm) return t;
  }
  throw new Error("bad time");
}

describe("12:53 AM ET: the night a weekday Yom Tov ends is like Saturday night", () => {
  it("customer service follows Saturday night's hours that evening, and stays closed until Yom Tov is over", async () => {
    const s = await getSettings();
    const ytEnd = tuesdayYomTovEnd();
    // a schedule where Saturday night (19:30-23:00) and Tuesday (09:00-17:00 only) differ, so the test can tell them apart
    const base = effectiveLine(loadHours(s as never), "cs").schedule;
    const sch: Schedule = { ...base, overrides: [], days: { ...base.days, "2": { closed: false, windows: [{ from: "09:00", to: "17:00" }] }, "6": { closed: false, windows: [{ from: "19:30", to: "23:00" }] } } };
    const ends = bookingLock(at(ytEnd, "12:00"), s as never).opensAt!;
    expect(ends).toBeTruthy();
    // before Yom Tov ends: closed, as on Shabbos
    expect(scheduleOpenNow(sch, at(ytEnd, "16:00"), s as never)).toBe(false);
    // after it ends: Saturday night's window (open at 10:30 PM, which Tuesday's own hours do not have)
    expect(scheduleOpenNow(sch, at(ytEnd, "22:30"), s as never)).toBe(true);
    expect(scheduleOpenNow(sch, at(ytEnd, "23:30"), s as never)).toBe(false); // Saturday night closes at 11
    // a regular Saturday night with the same schedule: the same answers at the same clock times
    let sat = addDaysISO(ytEnd, 4);
    while (isShabbosOrYomTov(addDaysISO(sat, -1)) || isShabbosOrYomTov(addDaysISO(sat, 1)) || kinds(sat).kinds.has("yomtov")) sat = addDaysISO(sat, 7);
    expect(scheduleOpenNow(sch, at(sat, "22:30"), s as never)).toBe(true);
    expect(scheduleOpenNow(sch, at(sat, "23:30"), s as never)).toBe(false);
    // Saturday night closed in Admin: the Yom Tov night is closed too
    const closedSat: Schedule = { ...sch, days: { ...sch.days, "6": { closed: true, windows: [] } } };
    expect(scheduleOpenNow(closedSat, at(ytEnd, "22:30"), s as never)).toBe(false);
  });
});
