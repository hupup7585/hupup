/** All business dates are plain "YYYY-MM-DD" strings in the business time zone. */

export const TZ = process.env.BUSINESS_TIMEZONE || "America/New_York";

export function todayISO(now: Date = new Date(), tz: string = TZ): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Deep check 06:00 M36 (Nov 28, 2026): a moment as New York date and time for file names, "YYYY-MM-DD-HH-MM"
 * (toISOString gave the UTC day and hour, so an evening file was named the next day).
 */
export function localStamp(at: Date = new Date(), tz: string = TZ): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}-${p.hour}-${p.minute}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function isValidISO(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function asUTC(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "Sunday, November 8" */
export function longDate(iso: string): string {
  return asUTC(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** "Sun Nov 8" */
export function shortDate(iso: string): string {
  return asUTC(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function weekdayShort(iso: string): string {
  return asUTC(iso).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });
}

export function dayOfMonth(iso: string): number {
  return Number(iso.slice(8, 10));
}

export function daysBetween(fromISO: string, toISO: string): string[] {
  const out: string[] = [];
  for (let d = fromISO; d <= toISO; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Monday of the week containing iso */
export function startOfWeek(iso: string): string {
  const dow = asUTC(iso).getUTCDay(); // 0 Sun
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function startOfMonth(iso: string): string {
  return iso.slice(0, 8) + "01";
}

export function endOfMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const ORDINALS = [
  "", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth",
  "twenty-first", "twenty-second", "twenty-third", "twenty-fourth", "twenty-fifth", "twenty-sixth", "twenty-seventh", "twenty-eighth", "twenty-ninth", "thirtieth",
  "thirty-first",
];

/** The day of the month as a spoken ordinal: 22 -> "twenty-second". */
export const ordinalWord = (n: number) => ORDINALS[n] ?? String(n);

/**
 * Every date the phone reads (Abraham, Nov 18, 2026): week day, month name, and the day as an ordinal, e.g.
 * "Sunday, November twenty-second", "Friday, December twenty-fifth".
 */
export function spokenLongDate(iso: string): string {
  const d = asUTC(iso);
  const wd = d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const mo = d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long" });
  return `${wd}, ${mo} ${ordinalWord(d.getUTCDate())}`;
}
