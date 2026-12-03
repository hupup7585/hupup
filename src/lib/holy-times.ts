import { addDaysISO, calendarDefaults, erevCandleLighting, kinds, reopenExtraMinutes, shabbesEndsAt, sunsetOn, type CalendarSettings } from "@/lib/jewish-calendar";
import { cutoffMinutesBeforeCandles } from "@/lib/closing-line";

/**
 * O-22 (deep check, Dec 2, 2026): the Shabbos and Yom Tov times every closing depends on (phone, pay links, website
 * checkout, emails, promos), for the next weeks, so Abraham can compare them with his luach. Read-only: a wrong day is
 * corrected with the existing date overrides (Business Hours & Holidays).
 */
export type HolyRun = {
  /** Erev: the weekday the run starts on */
  erev: string;
  /** The Shabbos / Yom Tov days of the run */
  days: string[];
  names: string[];
  candles: Date | null;
  shkiah: Date;
  /** The phone stops finishing bookings and payments (minutes before candle lighting, Admin) */
  cutoff: Date | null;
  /** The last day's end (the Admin reopen rule: Rabbeinu Tam, 72 minutes after sunset, to start) */
  ends: Date | null;
  /** The phone and bookings open again (the end plus the extra minutes, 2 to start) */
  reopens: Date | null;
};

const isHoly = (iso: string) => kinds(iso).kinds.has("shabbos") || kinds(iso).kinds.has("yomtov");

export function holyRuns(from: string, weeks = 12, s: CalendarSettings = calendarDefaults()): HolyRun[] {
  const out: HolyRun[] = [];
  const end = addDaysISO(from, weeks * 7);
  const cut = cutoffMinutesBeforeCandles(s as never);
  for (let d = from; d < end; d = addDaysISO(d, 1)) {
    if (isHoly(d) || !isHoly(addDaysISO(d, 1))) continue;
    const days: string[] = [];
    for (let x = addDaysISO(d, 1); isHoly(x); x = addDaysISO(x, 1)) days.push(x);
    const candles = erevCandleLighting(d, s);
    const last = days[days.length - 1];
    const ends = shabbesEndsAt(last, s);
    out.push({
      erev: d,
      days,
      names: [...new Set(days.flatMap((x) => kinds(x).namesEn).filter((n) => !/^Erev /.test(n)))],
      candles,
      shkiah: sunsetOn(d, s),
      cutoff: candles ? new Date(candles.getTime() - cut * 60_000) : null,
      ends,
      // as bookingLock: the end plus the extra minutes (Admin, 2 to start)
      reopens: ends ? new Date(ends.getTime() + reopenExtraMinutes(s as never) * 60_000) : null,
    });
  }
  return out;
}

export const timeWords = (d: Date | null) => (d ? d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) : "-");
export const dateWords = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
