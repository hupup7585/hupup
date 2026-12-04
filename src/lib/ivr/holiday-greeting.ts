/*
 * Phone idea #12, holiday greetings (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off). Already built: the whole
 * hotline's closed greetings on Shabbos and Yom Tov (closed_shabbos_greeting_dated and the Yom Tov one). New here: on an
 * open day the greeting is followed by a short wish for the day, picked by the Jewish calendar: Chanukah, Chol Hamoed,
 * Purim, Lag BaOmer, Erev Yom Tov or Erev Shabbes (one line, in that order). Admin "phoneHolidayGreeting" ("off" =
 * today, or "after_greeting"); Admin "phoneHolidayGreetingDays" (which days, all to start). Every line is a draft.
 */
import { addDaysISO, kinds } from "@/lib/jewish-calendar";

export const HOLIDAY_DAYS = ["chanukah", "chol_hamoed", "purim", "lag_baomer", "erev_yomtov", "erev_shabbes"] as const;
export type HolidayDay = (typeof HOLIDAY_DAYS)[number];
export const HOLIDAY_LINE: Record<HolidayDay, string> = {
  chanukah: "holiday_chanukah",
  chol_hamoed: "holiday_chol_hamoed",
  purim: "holiday_purim",
  lag_baomer: "holiday_lag_baomer",
  erev_yomtov: "holiday_erev_yomtov",
  erev_shabbes: "holiday_erev_shabbes",
};

const dow = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** Every holiday day this date is, in the order the wish is picked. */
export function holidayDays(iso: string): HolidayDay[] {
  const k = kinds(iso).kinds;
  if (k.has("yomtov") || k.has("shabbos")) return []; // the hotline is closed: the closed greetings
  const tomorrow = kinds(addDaysISO(iso, 1)).kinds;
  const out: HolidayDay[] = [];
  if (k.has("chanukah")) out.push("chanukah");
  if (k.has("cholHamoed")) out.push("chol_hamoed");
  if (k.has("purim")) out.push("purim");
  if (k.has("lagBaomer")) out.push("lag_baomer");
  if (tomorrow.has("yomtov")) out.push("erev_yomtov");
  if (dow(iso) === 5) out.push("erev_shabbes");
  return out;
}

export function holidayDaysOn(s: Record<string, unknown>): HolidayDay[] {
  const raw = s.phoneHolidayGreetingDays;
  const list = String(raw ?? HOLIDAY_DAYS.join(",")).split(/[\s,]+/).filter((d): d is HolidayDay => (HOLIDAY_DAYS as readonly string[]).includes(d));
  return list;
}

/** The wish line for today, or null (off, not a holiday day, or that day not chosen). */
export function holidayGreetingLine(s: Record<string, unknown>, iso: string): string | null {
  if (String(s.phoneHolidayGreeting ?? "off") !== "after_greeting") return null;
  const on = holidayDaysOn(s);
  const day = holidayDays(iso).find((d) => on.includes(d));
  return day ? HOLIDAY_LINE[day] : null;
}
