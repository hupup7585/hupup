import type { Settings } from "@/lib/settings";

/** Settings the Owner edits on the Jewish-calendar form. */
export const CALENDAR_KEYS = [
  "calendarEnabled",
  "erevShabbosClose",
  "erevYomTovClose",
  "candleLightingMinutes",
  "phoneCutoffMinutes",
  "sameDayCutoff",
  "sameDayCutoffErev",
  "sameDayHoursClose",
  "sameDayHoursFar",
  "sameDayCloseAreas",
  "shabbesSaveMinutes",
  "reopenAfter",
  "reopenExtraMinutes",
  "closeCholHamoed",
  "closeChanukah",
  "closePurim",
  "closeTishaBav",
  "closeMinorFasts",
  "closeLagBaomer",
  "calendarOverrides",
  "calendarLatitude",
  "calendarLongitude",
  "hoursMonThu",
  "hoursFridayOpen",
  "hoursSunday",
  "hoursMotzeiOpen",
  "hoursMotzeiCloseWinter",
  "hoursMotzeiCloseSummer",
  "hoursMotzeiSeason",
  "hoursCholHamoed",
  "hoursChanukah",
  "hoursWebsiteNote",
] as const satisfies readonly (keyof Settings)[];

/**
 * Deep check Nov 29 14:58 V5: the calendar form sends only the settings changed on it since it was loaded (or last
 * saved). It shares a page with the Business hours & holidays table, which saves calendarOverrides itself; sending the
 * whole form erased a day just saved in the table.
 */
export function changedCalendarValues(base: Record<string, string>, now: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== base[k]));
}

/** After the page reloads: a field not edited on the form takes the fresh saved value; an edited one keeps the edit. */
export function refreshCalendarForm(base: Record<string, string>, now: Record<string, string>, fresh: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys({ ...fresh, ...now }).map((k) => [k, now[k] !== base[k] ? now[k] : (fresh[k] ?? now[k])]));
}
