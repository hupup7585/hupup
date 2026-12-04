/*
 * Phone idea #3, hours by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): main menu key 7 can read
 * today's hours and the next open day, worked out from the Hours page with the same rules that ring the lines
 * (lineOpen: Shabbos, Yom Tov, Erev closes, the Owner's own days), so what the caller hears always matches when the
 * phones ring. Admin "key7HoursSource" = "today_next" (or "today_next_full": then the weekly hours too); which hours
 * (Admin "phoneHoursTodayLine": customer service or office) and when the next open day is said (Admin
 * "phoneHoursNextWhen": always, or only when closed for the rest of today). Every line is a draft (pending).
 */
import { lineOpen, loadHours, timeWords, type LineId } from "@/lib/hours-schedule";
import { localISO } from "@/lib/jewish-calendar";

export const HOURS_TODAY_LINES = ["hours_today_open", "hours_today_closed", "hours_today_done", "hours_next_open"] as const;
export type Window = { from: number; to: number };

const STEP = 15; // minutes; every Hours page time is on a quarter hour (Chatzos and candle lighting are cut to it)

/** The moment an Eastern clock time on a date is (handles summer time). */
export function easternAt(iso: string, minutes: number): Date {
  const noonUtc = Date.parse(`${iso}T12:00:00Z`);
  const offsetH = Number(new Date(noonUtc).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false })) - 12;
  return new Date(Date.parse(`${iso}T00:00:00Z`) + (minutes - offsetH * 60) * 60_000);
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The line's open windows on a date (Eastern minutes from midnight), checked every quarter hour. */
export function openWindows(s: Record<string, unknown>, line: LineId, iso: string): Window[] {
  const data = loadHours(s as never);
  const out: Window[] = [];
  for (let m = 0; m < 24 * 60; m += STEP) {
    if (!lineOpen(data, line, easternAt(iso, m), s as never)) continue;
    const last = out[out.length - 1];
    if (last && last.to === m) last.to = m + STEP;
    else out.push({ from: m, to: m + STEP });
  }
  return out;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "from 11 AM to 2 PM and from 7:30 PM to 10 PM"; a window to midnight says "midnight". */
export const windowsWords = (ws: Window[]) =>
  ws.map((w) => `from ${timeWords(hhmm(w.from))} to ${w.to >= 24 * 60 ? "midnight" : timeWords(hhmm(w.to))}`).join(" and ");

export type HoursToday = {
  today: Window[];
  /** open now or later today */
  stillOpenToday: boolean;
  next: { iso: string; windows: Window[] } | null;
};

/** Today's hours and the next open day (up to 21 days ahead) for the line. */
export function hoursToday(s: Record<string, unknown>, line: LineId, at: Date = new Date()): HoursToday {
  const iso = localISO(at);
  const today = openWindows(s, line, iso);
  const nowMin = Math.floor((at.getTime() - easternAt(iso, 0).getTime()) / 60_000);
  const stillOpenToday = today.some((w) => w.to > nowMin);
  let next: HoursToday["next"] = null;
  for (let i = 1; i <= 21 && !next; i++) {
    const d = addDays(iso, i);
    const ws = openWindows(s, line, d);
    if (ws.length) next = { iso: d, windows: ws };
  }
  return { today, stillOpenToday, next };
}

export const hoursTodayLine = (s: Record<string, unknown>): LineId => (String(s.phoneHoursTodayLine ?? "cs") === "office" ? "office" : "cs");
export const hoursNextWhen = (s: Record<string, unknown>) => (String(s.phoneHoursNextWhen ?? "always") === "when_closed" ? "when_closed" : "always");

/** The lines key 7 plays: [prompt key, values] in order. */
export function hoursTodayParts(h: HoursToday, s: Record<string, unknown>, sayDate: (iso: string) => string): [string, Record<string, string>][] {
  const out: [string, Record<string, string>][] = [];
  if (!h.today.length) out.push(["hours_today_closed", {}]);
  else if (!h.stillOpenToday) out.push(["hours_today_done", {}]);
  else out.push(["hours_today_open", { windows: windowsWords(h.today) }]);
  const sayNext = hoursNextWhen(s) === "always" || !h.stillOpenToday;
  if (sayNext && h.next) out.push(["hours_next_open", { day: sayDate(h.next.iso), windows: windowsWords(h.next.windows) }]);
  return out;
}
