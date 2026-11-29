/**
 * Week rows (Abraham, Nov 28, 2026, 7:43 PM): "It's not possible to change the week. Only the months. Whole month
 * together. I wanna can change every week. The week what we stay now should be in the top line. And then the next
 * week and so on." Weeks run Sunday to Shabbes. All dates are plain calendar days (YYYY-MM-DD, worked out at noon
 * UTC), so a clock change (daylight saving time) never moves a day. "Today" is the Eastern date (todayISO()).
 */
export const WEEKS_SHOWN = 5;

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const add = (d: string, n: number) => {
  const x = at(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
};

/** The Sunday that starts this date's week. */
export const weekStart = (d: string) => add(d, -at(d).getUTCDay());

/** Move a week start by whole weeks (negative = back). */
export const shiftWeeks = (sunday: string, by: number) => add(weekStart(sunday), 7 * by);

/** Jump a month: the week holding the 1st of the next (or previous) month, from the month of the top row's Saturday. */
export function shiftMonthWeeks(sunday: string, by: number): string {
  const sat = at(add(weekStart(sunday), 6));
  const first = new Date(Date.UTC(sat.getUTCFullYear(), sat.getUTCMonth() + by, 1, 12));
  return weekStart(iso(first));
}

/** The days shown: `weeks` rows of 7 from this Sunday. */
export const weekDays = (sunday: string, weeks = WEEKS_SHOWN) => Array.from({ length: weeks * 7 }, (_, i) => add(weekStart(sunday), i));

/** "November 2026", "November – December 2026" or "December 2026 – January 2027" for the days shown. */
export function monthsTitle(days: string[]): string {
  const name = (d: string) => at(d).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return "";
  const y1 = first.slice(0, 4);
  const y2 = last.slice(0, 4);
  if (first.slice(0, 7) === last.slice(0, 7)) return `${name(first)} ${y1}`;
  return y1 === y2 ? `${name(first)} – ${name(last)} ${y2}` : `${name(first)} ${y1} – ${name(last)} ${y2}`;
}

/** Where a date picker starts: this week on top, unless the chosen date is further out (then its week on top). */
export function pickerStart(today: string, value: string, weeks = WEEKS_SHOWN): string {
  const now = weekStart(today);
  if (!value || value < today) return now;
  return value > add(now, weeks * 7 - 1) ? weekStart(value) : now;
}

/** Past days (before today, Eastern): dark grey with white text, so it is clear at a glance the day is over. */
export const PAST_DAY_CLASS = "border-[#374151] bg-[#4B5563] text-white";
export const isPastDay = (d: string, today: string) => d < today;
