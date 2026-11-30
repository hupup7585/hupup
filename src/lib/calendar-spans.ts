/**
 * The Calendar's week lengths (settings plan, step 4: "weeks shown (1, 2, 4, 5); switch for the 5 weeks view"). Every
 * length is offered unless the Owner switched it off in the "Week lengths" box on the Calendar (the setting
 * calendarSpansOff holds the switched-off lengths in days, one per line). At least one length always stays on.
 */
export const CALENDAR_SPANS = [
  [7, "Week"],
  [14, "2 weeks"],
  [28, "4 weeks"],
  [35, "5 weeks"],
] as const;
export type CalendarSpan = (typeof CALENDAR_SPANS)[number][0];

/** The lengths still offered (never none: if every length is off, all are offered). */
export function calendarSpansOn(value: unknown): CalendarSpan[] {
  const off = new Set(String(value ?? "").split("\n").map((x) => Number(x.trim())));
  const on = CALENDAR_SPANS.map(([d]) => d).filter((d) => !off.has(d));
  return on.length ? on : CALENDAR_SPANS.map(([d]) => d);
}

/** The length to show: the one asked for when it is offered, else one week when offered, else the first offered. */
export function pickSpan(asked: unknown, on: CalendarSpan[]): CalendarSpan {
  const n = Number(asked);
  if (on.includes(n as CalendarSpan)) return n as CalendarSpan;
  return on.includes(7) ? 7 : on[0];
}
