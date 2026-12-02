import { addDays, todayISO } from "@/lib/dates";

/**
 * Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): in the summer (about June 19 to July 3, 2027) the
 * Mutze Shabbos delivery time falls after midnight (for example 12:15 AM). Any delivery time from midnight until the
 * cut-off (6:00 AM to start, the mutzeNightCutoff setting in Admin > Offers) belongs to the Mutze Shabbos of the Saturday
 * before: every staff screen shows it under that Saturday as "Mutze Shabbos, 12:15 AM", never as Sunday. Between
 * midnight and the cut-off, a driver's "today" is still the Saturday.
 */
export const MUTZE_NIGHT_CUTOFF_DEFAULT = "06:00";

/** "06:00" → 360 minutes; anything that is not a real clock time is the 6:00 AM default. */
export function cutoffMinutes(v: unknown): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : 360;
}

/** The last clock time written in a delivery time ("Mutze Shabbos, delivery from 12:15 AM" → 15; "9:30 PM" → 1290). */
export function clockMinutes(text: string | null | undefined): number | null {
  const all = [...String(text ?? "").matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?\s*[Mm]\b/g)];
  const m = all[all.length - 1];
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h < 1 || h > 12 || min > 59) return null;
  return ((h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0)) * 60 + min;
}

/** "12:15 AM" written the usual way, from minutes after midnight. */
const clock = (mins: number) => `${Math.floor(mins / 60) % 12 || 12}:${String(mins % 60).padStart(2, "0")} ${mins < 720 ? "AM" : "PM"}`;

const isMutze = (t: string | null | undefined) => /mutze\s+shab/i.test(String(t ?? ""));
const isSunday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 0;
const isSaturday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 6;

/** A Sunday booking whose delivery time is from midnight until the cut-off: it is the Saturday before's Mutze Shabbos. */
export function afterMidnightMutze(eventDate: string, deliveryTime: string | null | undefined, cutoff: unknown = MUTZE_NIGHT_CUTOFF_DEFAULT): boolean {
  if (!isSunday(eventDate)) return false;
  const m = clockMinutes(deliveryTime);
  return m !== null && m < cutoffMinutes(cutoff);
}

/** The day a staff screen lists the delivery under: the Saturday before for an after-midnight Mutze Shabbos. */
export function staffDeliveryDay(eventDate: string, deliveryTime: string | null | undefined, cutoff?: unknown): string {
  return afterMidnightMutze(eventDate, deliveryTime, cutoff) ? addDays(eventDate, -1) : eventDate;
}

/**
 * The delivery time as staff screens show it: "Mutze Shabbos, 12:15 AM" for a Mutze Shabbos delivery (booked on the
 * Saturday, or on the Sunday after midnight); otherwise null (the screen shows its usual window).
 */
export function mutzeTimeLabel(eventDate: string, deliveryTime: string | null | undefined, cutoff?: unknown): string | null {
  const m = clockMinutes(deliveryTime);
  if ((isSaturday(eventDate) && isMutze(deliveryTime)) || afterMidnightMutze(eventDate, deliveryTime, cutoff)) return m === null ? "Mutze Shabbos" : `Mutze Shabbos, ${clock(m)}`;
  return null;
}

/**
 * Where a delivery goes in a day's list (minutes): its clock time, but a Mutze Shabbos time after midnight goes after
 * every other time of that Saturday (12:15 AM is the last run of the night, not the first of the day). No time: last.
 */
export function staffTimeSortKey(eventDate: string, deliveryTime: string | null | undefined, cutoff?: unknown): number {
  const m = clockMinutes(deliveryTime);
  if (m === null) return 3000;
  const night = afterMidnightMutze(eventDate, deliveryTime, cutoff) || (isSaturday(eventDate) && isMutze(deliveryTime) && m < cutoffMinutes(cutoff));
  return night ? 1440 + m : m;
}

/** Staff "today" (Eastern): from midnight until the cut-off on a Sunday it is still the Saturday (Mutze Shabbos night). */
export function staffToday(now: Date = new Date(), cutoff?: unknown): string {
  const today = todayISO(now);
  if (!isSunday(today)) return today;
  const [h, m] = now.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  return ((h % 24) * 60 + m < cutoffMinutes(cutoff)) ? addDays(today, -1) : today;
}

/** For a day's lists: orders of `day` and of the day after, kept when their staff day is `day`. */
export function onStaffDay<T extends { eventDate: string; deliveryTime: string | null }>(rows: T[], day: string, cutoff?: unknown): T[] {
  return rows.filter((r) => staffDeliveryDay(r.eventDate, r.deliveryTime, cutoff) === day);
}
