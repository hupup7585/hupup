import { fixedFromISO, hebrewFromISO } from "@/lib/hup-calendar/hebrew-date";
import { holidaysOn, type Holiday } from "@/lib/hup-calendar/holidays";
import { renderEnglish, renderHebrew } from "@/lib/hup-calendar/names";
import { zmanim as solarTimes } from "@/lib/hup-calendar/zmanim";
import type { Settings } from "@/lib/settings";
import { SETTING_DEFAULTS } from "@/lib/settings";

/**
 * Jewish calendar open/closed rules (Abraham, 2026-11-06), shared by the POS, the hotline and booking checks.
 * Hup Up's own calendar (src/lib/hup-calendar, written in-house, no outside library). Diaspora (two-day Yom Tov).
 * Zmanim for Monroe / Kiryas Joel, NY.
 *
 * Closed all day: every Shabbes and Yom Tov (Rosh Hashanah, Yom Kippur, Sukkos 1-2, Shemini Atzeres, Simchas
 * Torah, Pesach 1-2 and 7-8, Shavuos 1-2). Open: Chol Hamoed, Chanukah. Admin toggles (defaults): Purim closed,
 * Tisha B'Av closed, minor fasts open, Lag Ba'Omer open. Erev Shabbes and Erev Yom Tov close at chatzos (or at
 * candle lighting if set). Reopen after Shabbes / Yom Tov at tzeis (8.5 degrees) or N minutes after sunset.
 * Owner overrides by date win over everything.
 */

export type CalendarSettings = Pick<
  Settings,
  | "calendarEnabled"
  | "calendarLatitude"
  | "calendarLongitude"
  | "erevShabbosClose"
  | "erevYomTovClose"
  | "candleLightingMinutes"
  | "reopenAfter"
  | "reopenExtraMinutes"
  | "closeCholHamoed"
  | "closeChanukah"
  | "closePurim"
  | "closeTishaBav"
  | "closeMinorFasts"
  | "closeLagBaomer"
  | "closeMutzeShabbos"
  | "holidayEveBefore"
  | "holidayEveHours"
  | "calendarOverrides"
  | "calendarDayExtras"
>;

import { TZ } from "@/lib/dates";
import { placeFrom } from "@/lib/business-location";
export const TIME_ZONE = TZ; // one business time zone for dates and zmanim (B28)
const yes = (v: string) => v.trim().toLowerCase() === "yes";

export function calendarDefaults(): CalendarSettings {
  return { ...SETTING_DEFAULTS };
}

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}
export function addDaysISO(iso: string, n: number) {
  const { y, m, d } = parts(iso);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
/** The calendar date in Kiryas Joel for an instant. */
export function localISO(at: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
function weekday(iso: string) {
  const { y, m, d } = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 6 = Saturday
}

function place(s: CalendarSettings) {
  return placeFrom(s); // Books item 55: the one location (business-location.ts)
}
/** Sunrise, sunset, chatzos and tzeis for a date at the business's location. */
function zmanim(iso: string, s: CalendarSettings) {
  const z = solarTimes(iso, place(s));
  return { sunset: z.sunset, chatzot: z.chatzos, tzeit: z.tzeis };
}

/** WB-53: chatzos (midday) on a date at the business's location. */
export function chatzosOn(iso: string, s: CalendarSettings = calendarDefaults()): Date {
  return zmanim(iso, s).chatzot();
}

function events(iso: string): Holiday[] {
  return holidaysOn(fixedFromISO(iso));
}

export type Kind = "shabbos" | "yomtov" | "cholHamoed" | "chanukah" | "purim" | "tishaBav" | "minorFast" | "lagBaomer";

/**
 * Holiday names for one day, three ways, same order: `names` (calendar names, e.g. "Sukkos I"), `namesEn` (Abraham's
 * Ashkenazi English names for the phone line, e.g. "Sukkos"), `namesYi` (Hebrew-letter names for staff screens).
 */
export function kinds(iso: string): { kinds: Set<Kind>; names: string[]; namesEn: string[]; namesYi: string[] } {
  const k = new Set<Kind>();
  const names: string[] = [];
  const namesEn: string[] = [];
  const namesYi: string[] = [];
  if (weekday(iso) === 6) {
    k.add("shabbos");
    names.push("Shabbes");
    namesEn.push("Shabbes");
    namesYi.push("שבת");
  }
  for (const e of events(iso)) {
    const f = new Set(e.flags);
    const key = e.key;
    if (f.has("CHAG")) k.add("yomtov");
    else if (f.has("CHOL_HAMOED")) k.add("cholHamoed");
    if (key.startsWith("Chanukah")) k.add("chanukah");
    if (key === "Purim") k.add("purim");
    if (key.startsWith("Tish'a B'Av")) k.add("tishaBav");
    if (f.has("MINOR_FAST") && key !== "Ta'anit Bechorot") k.add("minorFast");
    if (key === "Lag BaOmer") k.add("lagBaomer");
    if (f.has("CHAG") || f.has("CHOL_HAMOED") || f.has("MINOR_FAST") || f.has("MAJOR_FAST") || f.has("MINOR_HOLIDAY") || f.has("EREV") || key.startsWith("Chanukah") || key === "Purim" || key === "Lag BaOmer") {
      names.push(e.name);
      namesEn.push(e.proposedEn ?? e.name);
      namesYi.push(e.proposedYi ?? e.name);
    }
  }
  return { kinds: k, names, namesEn, namesYi };
}

/** The Owner's entry for one day (admin "Holidays & hours"): Open or Closed, optional hours, notes. */
export type DayOverride = { open: boolean; hours: string | null; note: string };

/**
 * Owner overrides, one line per day: "2027-04-25 open 10:30-22:30 Notes" or "2027-01-01 closed Notes".
 * Hours (24-hour "HH:MM-HH:MM") are optional and only apply to open days. Older lines without hours still work.
 */
export function parseOverrides(text: string): Map<string, DayOverride> {
  const m = new Map<string, DayOverride>();
  for (const line of text.split("\n")) {
    const r = line.trim().match(/^(\d{4}-\d{2}-\d{2})\s+(open|closed)\b(?:\s+(\d{1,2}:\d{2}-\d{1,2}:\d{2})(?=\s|$))?\s*(.*)$/i);
    if (r) m.set(r[1], { open: r[2].toLowerCase() === "open", hours: r[2].toLowerCase() === "open" ? r[3] ?? null : null, note: r[4] });
  }
  return m;
}

export function formatOverrides(m: Map<string, DayOverride>): string {
  return [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, o]) => [d, o.open ? "open" : "closed", o.open && o.hours ? o.hours : "", o.note.replace(/\s+/g, " ").trim()].filter(Boolean).join(" "))
    .join("\n");
}

/** Books item 54: a day's name and the phone lines its entry is for (none = every line and bookings). */
export type DayExtra = { name?: string; lines?: string[] };
export function parseDayExtras(text: string | undefined): Record<string, DayExtra> {
  try {
    const o = JSON.parse(text || "{}");
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    const out: Record<string, DayExtra> = {};
    for (const [d, v] of Object.entries(o as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !v || typeof v !== "object") continue;
      const x = v as { name?: unknown; lines?: unknown };
      const name = typeof x.name === "string" ? x.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      const lines = Array.isArray(x.lines) ? x.lines.filter((l): l is string => typeof l === "string" && /^[a-z]+$/.test(l)) : [];
      out[d] = { ...(name ? { name } : {}), ...(lines.length ? { lines } : {}) };
    }
    return out;
  } catch {
    return {};
  }
}

/** The Owner's entry for a day that is for some lines only (null when the day has none, or it is for every line). */
export function lineOverrideFor(iso: string, s: CalendarSettings): (DayOverride & { lines: string[] }) | null {
  const lines = parseDayExtras(s.calendarDayExtras)[iso]?.lines;
  const o = parseOverrides(s.calendarOverrides).get(iso);
  return o && lines?.length ? { ...o, lines } : null;
}

/** The Owner's entries for every line and bookings (an entry for some lines only is left out: see lineOverrideFor). */
function overrides(s: CalendarSettings): Map<string, DayOverride> {
  const m = parseOverrides(s.calendarOverrides);
  const extras = parseDayExtras(s.calendarDayExtras);
  for (const [d, x] of Object.entries(extras)) if (x.lines?.length) m.delete(d);
  return m;
}

/** The Owner's entry for a day, if any. */
export function overrideFor(iso: string, s: CalendarSettings = calendarDefaults()): DayOverride | null {
  return overrides(s).get(iso) ?? null;
}

function shabbosOrYomTov(iso: string) {
  const k = kinds(iso).kinds;
  return k.has("shabbos") || k.has("yomtov");
}

export type DayInfo = {
  date: string;
  hebrew: string;
  hebrewHe: string;
  names: string[];
  /** Ashkenazi English names (phone line) and Hebrew-letter names (staff screens), same order as names */
  namesEn: string[];
  namesYi: string[];
  /** Why the day is closed, as said on the phone line (Ashkenazi English) and shown on staff screens (Hebrew letters) */
  reasonEn: string | null;
  reasonYi: string | null;
  /** Closed for the whole day (no deliveries, pickups or bookings for that day). */
  closed: boolean;
  reason: string | null;
  /** Erev Shabbes / Erev Yom Tov: open in the morning, closes at this time. */
  closesAt: Date | null;
  closesAtLabel: string | null;
  /** On a Shabbes/Yom Tov day followed by an open day: reopens this evening (after tzeis). */
  reopensAt: Date | null;
};

function reasonFor(k: Set<Kind>, names: string[], alt: string[] = names): string {
  if (k.has("yomtov")) {
    const i = names.findIndex((n) => !/^Erev|Shabbes/.test(n));
    // deep check Nov 30 11:58 B27: the calendar names Rosh Hashana with its year ("Rosh Hashana 5787"); the reason
    // shown on staff screens is the day's name only
    return i >= 0 ? alt[i].replace(/ \d{4}$/, "") : alt === names ? "Yom Tov" : "יום טוב";
  }
  if (k.has("shabbos")) return alt[names.indexOf("Shabbes")] ?? "Shabbes";
  return alt[0] ?? "Closed";
}

function fullClosed(iso: string, s: CalendarSettings): { closed: boolean; reason: string | null } {
  const o = overrides(s).get(iso);
  if (o && !o.open) return { closed: true, reason: o.note || "Closed by the owner" };
  // Extra check N1: an "Open" entry never opens Shabbes or Yom Tov (Hark C1: that closing is protected); it can only
  // open a day the other closing rules would close (Chanukah, Chol Hamoed, fasts...)
  if (yes(s.calendarEnabled) && shabbosOrYomTov(iso)) {
    const { kinds: k, names } = kinds(iso);
    return { closed: true, reason: reasonFor(k, names) };
  }
  if (o) return { closed: false, reason: null };
  if (!yes(s.calendarEnabled)) return { closed: false, reason: null };
  const { kinds: k, names } = kinds(iso);
  const closed =
    k.has("shabbos") ||
    k.has("yomtov") ||
    (k.has("cholHamoed") && yes(s.closeCholHamoed)) ||
    (k.has("chanukah") && yes(s.closeChanukah)) ||
    (k.has("purim") && yes(s.closePurim)) ||
    (k.has("tishaBav") && yes(s.closeTishaBav)) ||
    (k.has("minorFast") && yes(s.closeMinorFasts)) ||
    (k.has("lagBaomer") && yes(s.closeLagBaomer));
  return { closed, reason: closed ? reasonFor(k, names) : null };
}

function fmt(d: Date) {
  return d.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" });
}

/**
 * Reopen time after Shabbes or Yom Tov (Hark's review C1, Nov 26, 2026): minutes after sunset from Admin, or tzeis.
 * Never earlier than nightfall (tzeis, 8.5 degrees), whatever is stored, so a mistyped small number can never open
 * the hotline or bookings during Shabbes or Yom Tov.
 */
function reopenTime(z: ReturnType<typeof zmanim>, reopenAfter: string): Date {
  const nightfall = z.tzeit(8.5);
  const t = String(reopenAfter ?? "").trim();
  const chosen = /^\d+$/.test(t) ? new Date(z.sunset().getTime() + Number(t) * 60_000) : nightfall;
  return nightfall && chosen.getTime() < nightfall.getTime() ? nightfall : chosen;
}

/**
 * When a Shabbes or Yom Tov day ends (the reopen rule of Admin's calendar), whether or not the next day is open
 * (dayInfo's reopensAt is empty when the next day is closed too). Not Shabbes or Yom Tov: null.
 */
export function shabbesEndsAt(iso: string, s: CalendarSettings = calendarDefaults()): Date | null {
  return shabbosOrYomTov(iso) ? reopenTime(zmanim(iso, s), s.reopenAfter) : null;
}

/**
 * Candle lighting, minutes before sunset: 10 to 60 from Admin. Books item 56 (Abraham, Dec 2, 2026: "one value only"):
 * a blank or unusable value uses the setting's own starting value (15, Abraham Nov 14), never a second number (it was 18).
 */
export function candleMinutes(v: string | number | undefined): number {
  const n = Number(v);
  if (v !== "" && v != null && Number.isInteger(n) && n >= 10 && n <= 60) return n;
  return Number(SETTING_DEFAULTS.candleLightingMinutes);
}

/** Everything about one calendar day. */
export function dayInfo(iso: string, s: CalendarSettings = calendarDefaults()): DayInfo {
  const hd = hebrewFromISO(iso);
  const { kinds: k, names, namesEn, namesYi } = kinds(iso);
  const today = fullClosed(iso, s);
  // Owner overrides keep their own note; calendar closures get the approved holiday names
  const byCalendar = today.closed && today.reason === reasonFor(k, names);
  const reasonEn = !today.closed ? null : byCalendar ? reasonFor(k, names, namesEn) : today.reason;
  const reasonYi = !today.closed ? null : byCalendar ? reasonFor(k, names, namesYi) : today.reason;
  let closesAt: Date | null = null;
  let closesAtLabel: string | null = null;
  let reopensAt: Date | null = null;
  const z = zmanim(iso, s);
  const tomorrow = addDaysISO(iso, 1);
  // Extra check N1: an "Open" entry on an Erev day (for a note or hours) keeps the early close before Shabbes / Yom Tov
  if (!today.closed && yes(s.calendarEnabled) && shabbosOrYomTov(tomorrow) && !fullClosed(iso, { ...s, calendarOverrides: "" }).closed) {
    const isShabbos = weekday(tomorrow) === 6 && !kinds(tomorrow).kinds.has("yomtov");
    const mode = isShabbos ? s.erevShabbosClose : s.erevYomTovClose;
    closesAt = mode === "candles" ? new Date(z.sunset().getTime() - candleMinutes(s.candleLightingMinutes) * 60_000) : z.chatzot();
    // written on Admin screens: "Shabbos" (capitals guide; "Shabbes" only in phone recordings)
    closesAtLabel = `${isShabbos ? "Erev Shabbos" : "Erev Yom Tov"}: closes at ${mode === "candles" ? "candle lighting" : "chatzos"} (${fmt(closesAt)})`;
  }
  if (today.closed && shabbosOrYomTov(iso) && !fullClosed(tomorrow, s).closed) {
    reopensAt = reopenTime(z, s.reopenAfter);
  }
  return {
    date: iso,
    hebrew: renderEnglish(hd),
    hebrewHe: renderHebrew(hd),
    names,
    namesEn,
    namesYi,
    closed: today.closed,
    reason: today.reason,
    reasonEn,
    reasonYi,
    closesAt,
    closesAtLabel,
    reopensAt,
  };
}

/** Candle lighting on Erev Shabbes / Erev Yom Tov (Monroe, NY 10950 zmanim), or null on other days. */
export function erevCandleLighting(iso: string, s: CalendarSettings = calendarDefaults()): Date | null {
  if (!shabbosOrYomTov(addDaysISO(iso, 1)) || shabbosOrYomTov(iso)) return null;
  return new Date(zmanim(iso, s).sunset().getTime() - candleMinutes(s.candleLightingMinutes) * 60_000);
}

/** Sunset (shkiah) on a date at the calendar's place (Monroe, NY), the same sunset candle lighting is counted from. */
export const sunsetOn = (iso: string, s: CalendarSettings = calendarDefaults()): Date => zmanim(iso, s).sunset();

/** Today is Shabbes or Yom Tov (nothing rings). */
export const isShabbosOrYomTov = (iso: string) => shabbosOrYomTov(iso);

/** First day on or after `iso` that is not closed all day. */
export function nextOpenDay(iso: string, s: CalendarSettings = calendarDefaults()): string {
  let d = iso;
  for (let i = 0; i < 60; i++) {
    if (!dayInfo(d, s).closed) return d;
    d = addDaysISO(d, 1);
  }
  return d;
}

/** Is the business open at this moment (hotline greeting)? */
export function openNow(at: Date = new Date(), s: CalendarSettings = calendarDefaults()): { open: boolean; reason: string | null; reopensAt: Date | null } {
  const iso = localISO(at);
  const info = dayInfo(iso, s);
  // the same 2 extra minutes as every other reopen after Shabbes / Yom Tov (bookingLock)
  const plus = (d: Date | null): Date | null => (d ? new Date(d.getTime() + reopenExtraMinutes(s) * 60_000) : d);
  if (info.closed) {
    const reopens = plus(info.reopensAt);
    if (reopens && at >= reopens) return { open: true, reason: null, reopensAt: null };
    return { open: false, reason: info.reason, reopensAt: reopens };
  }
  if (info.closesAt && at >= info.closesAt) {
    const tomorrow = dayInfo(addDaysISO(iso, 1), s);
    return { open: false, reason: tomorrow.reason ?? info.closesAtLabel, reopensAt: plus(tomorrow.reopensAt) };
  }
  return { open: true, reason: null, reopensAt: null };
}

export type BookingCheck = { ok: boolean; message: string | null; pickupWarning: string | null; suggestedPickup: string | null; day: DayInfo };

/** Can an event (delivery) day be booked? Flags a pickup ("next day") that falls on a closed day. */
export function checkEventDate(iso: string, s: CalendarSettings = calendarDefaults()): BookingCheck {
  const day = dayInfo(iso, s);
  if (day.closed) return { ok: false, message: `We're closed on that day (${day.reason}).`, pickupWarning: null, suggestedPickup: null, day };
  const pickup = addDaysISO(iso, 1);
  const p = dayInfo(pickup, s);
  if (p.closed) {
    const next = nextOpenDay(pickup, s);
    return { ok: true, message: null, pickupWarning: `The next day (${pickup}) is ${p.reason}, so pickup can't be that day. Next open day: ${next}.`, suggestedPickup: next, day };
  }
  return { ok: true, message: null, pickupWarning: null, suggestedPickup: null, day };
}

/**
 * Booking lock (Abraham, Nov 14, 2026): no booking on Shabbes or Yom Tov. It closes at candle lighting on Erev (15
 * minutes before shkia in Monroe) and opens again after Shabbes or the last Yom Tov day at the reopen time from
 * Admin (Rabbeinu Tam, 72 minutes after sunset). Working days (Chol Hamoed, Chanukah, Purim, Tisha B'Av, Lag BaOmer)
 * are never locked by this. Nobody has to switch it on or off.
 */
/** Minutes after Rabbeinu Tam (Monroe) the hotline stays closed after Shabbes (Abraham, Nov 19, 2026). The default. */
export const SHABBES_EXTRA_MINUTES = 2;
/**
 * Item 48 (new plan, Abraham, Dec 2, 2026): the extra minutes after the reopen time are the Owner's to change on the
 * calendar settings (0 to 30; the starting value is 2, today's rule). Closing stays locked.
 */
export function reopenExtraMinutes(s?: Partial<Pick<Settings, "reopenExtraMinutes">> | null): number {
  const raw = String(s?.reopenExtraMinutes ?? "").trim();
  const n = /^\d+$/.test(raw) ? Number(raw) : SHABBES_EXTRA_MINUTES;
  return Math.min(30, Math.max(0, n));
}

export function bookingLock(at: Date = new Date(), s: CalendarSettings = calendarDefaults()): { locked: boolean; reason: "Shabbes" | "Yom Tov" | null; opensAt: Date | null } {
  const iso = localISO(at);
  const reasonFor = (d: string): "Shabbes" | "Yom Tov" => (kinds(d).kinds.has("yomtov") ? "Yom Tov" : "Shabbes");
  const reopenFrom = (d: string): Date | null => {
    // the last Shabbes or Yom Tov day of the run opens at night; earlier days stay locked all night
    let last = d;
    while (shabbosOrYomTov(addDaysISO(last, 1))) last = addDaysISO(last, 1);
    const z = zmanim(last, s);
    const opens = reopenTime(z, s.reopenAfter);
    // Hark for Abraham, Nov 19, 2026: after Shabbes the hotline stays closed until 2 minutes after Rabbeinu Tam.
    // Item 34 (Nov 30, 2026, 12:53 AM ET): the night a weekday Yom Tov ends is treated exactly like Saturday night,
    // so every run (Shabbes or Yom Tov) reopens 2 minutes after its reopen time.
    return opens ? new Date(opens.getTime() + reopenExtraMinutes(s) * 60_000) : opens;
  };
  if (shabbosOrYomTov(iso)) {
    const opensAt = reopenFrom(iso);
    if (opensAt && at >= opensAt) return { locked: false, reason: null, opensAt: null };
    return { locked: true, reason: reasonFor(iso), opensAt };
  }
  const candles = erevCandleLighting(iso, s);
  if (candles && at >= candles) {
    const next = addDaysISO(iso, 1);
    return { locked: true, reason: reasonFor(next), opensAt: reopenFrom(next) };
  }
  return { locked: false, reason: null, opensAt: null };
}

/**
 * The phone's booking cut-off (Abraham, Nov 26, 2026, 11:51 PM): from `minutes` before candle lighting on Erev
 * Shabbes and Erev Yom Tov, and all through Shabbes and Yom Tov, no booking is finished and nothing is paid on the
 * phone. `opensAt` is when the phone opens again (the same time as bookingLock: the Admin reopen time, 72 minutes
 * after sunset = Rabbeinu Tam, plus 2 minutes after Shabbes).
 */
export function bookingCutoff(at: Date = new Date(), s: CalendarSettings = calendarDefaults(), minutes = 15): { cut: boolean; reason: "Shabbes" | "Yom Tov" | null; opensAt: Date | null } {
  const lock = bookingLock(at, s);
  if (lock.locked) return { cut: true, reason: lock.reason, opensAt: lock.opensAt };
  const candles = erevCandleLighting(localISO(at), s);
  const m = Number.isInteger(minutes) && minutes >= 0 && minutes <= 120 ? minutes : 15;
  if (candles && at.getTime() >= candles.getTime() - m * 60_000) {
    const then = bookingLock(candles, s);
    return { cut: true, reason: then.reason, opensAt: then.opensAt };
  }
  return { cut: false, reason: null, opensAt: null };
}

/**
 * Same-day bookings (Abraham, Nov 27, 2026, 12:19 AM): today can be booked only before the cut-off: 3:30 PM on regular
 * days, chatzos on Friday and Erev Yom Tov (both from Admin). Other dates are not affected.
 */
export function sameDayOpen(iso: string, at: Date, s: CalendarSettings & { sameDayCutoff?: string; sameDayCutoffErev?: string } = calendarDefaults()): boolean {
  if (iso !== localISO(at)) return true;
  const erev = weekday(iso) === 5 || erevCandleLighting(iso, s) !== null;
  const raw = String((erev ? s.sameDayCutoffErev : s.sameDayCutoff) ?? (erev ? "chatzos" : "15:30")).trim().toLowerCase();
  let cut: Date | null;
  if (raw === "chatzos") cut = zmanim(iso, s).chatzot();
  else {
    const m = /^(\d{1,2}):(\d{2})$/.exec(raw) ?? /^(\d{1,2}):(\d{2})$/.exec(erev ? "12:00" : "15:30")!;
    const mins = Number(m[1]) * 60 + Number(m[2]);
    const nowMins = Number(at.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" })) % 24 * 60 + Number(at.toLocaleString("en-US", { minute: "numeric", timeZone: "America/New_York" }));
    return nowMins < mins;
  }
  return cut ? at.getTime() < cut.getTime() : true;
}
