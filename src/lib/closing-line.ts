import { candleMinutes, reopenExtraMinutes, localISO, shabbesEndsAt, type CalendarSettings } from "@/lib/jewish-calendar";

/**
 * Shabbos / Yom Tov closing line (Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM ET), Monroe NY 10950.
 *
 * 1. The closing mode starts `phoneClosingMinutes` (Admin, 16) before shkiah on Erev Shabbos and Erev Yom Tov, which is
 *    1 minute before candle lighting. The phone's cut-off (bookingCutoff) counts minutes before candle lighting, so this
 *    gives it that number (never below candle lighting itself, where everything is locked anyway).
 * 6. The end time callers hear = the zman + 2 hours 1 minute: the link opens `closingLinkOpenAfterMinutes` (1) after the
 *    zman and stays open the payment link's window after Shabbos (`payReopenWindowMinutes`, two hours). The hold ends at
 *    that same moment. Back-to-back closed days: the end of the last day.
 * 7. Which zman (Rabbeinu Tam, or tzeis = the regular Mutze Shabbos zman) is an Admin choice, Rabbeinu Tam until
 *    Abraham decides.
 */
type St = CalendarSettings & Record<string, unknown>;

const int = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

/** Minutes before shkiah the closing mode starts (Admin, 16 by default). */
export const closingMinutes = (st: St) => int(st.phoneClosingMinutes, 16, 0, 120);

/** The same moment as minutes before candle lighting, for bookingCutoff (0 = at candle lighting). */
export function cutoffMinutesBeforeCandles(st: St): number {
  return Math.min(120, Math.max(0, closingMinutes(st) - candleMinutes(st.candleLightingMinutes as string | undefined)));
}

/**
 * PH-27 (Dec 2, 2026): one rule (today, since Dec 2): payments close with the closing line. "both": payments and pay
 * links also keep the older silent cut-off (phoneCutoffMinutes before candle lighting), whichever comes first.
 */
export function paymentCutoffMinutesBeforeCandles(st: St): number {
  const closing = cutoffMinutesBeforeCandles(st);
  if (String(st.cutoffRules ?? "one") !== "both") return closing;
  return Math.max(closing, int(st.phoneCutoffMinutes, 15, 0, 120));
}

/** PH-27: the Erev Shabbos / Erev Yom Tov timeline for Admin: each moment, newest last (null when the day has none). */
export function cutoffTimeline(candles: Date | null, st: St): { at: Date; what: string }[] | null {
  if (!candles) return null;
  const at = (m: number) => new Date(candles.getTime() - m * 60_000);
  const closing = cutoffMinutesBeforeCandles(st);
  const pay = paymentCutoffMinutesBeforeCandles(st);
  const card = int(st.phoneCardStopMinutes, 10, 0, 60);
  const rows: { at: Date; what: string }[] = [];
  if (card) rows.push({ at: at(pay + card), what: "No new card payment starts on the phone (callers get the payment link)" });
  if (pay !== closing) rows.push({ at: at(pay), what: "Payments and pay links close (the older cut-off)" });
  rows.push({ at: at(closing), what: pay === closing ? "The closing line starts; payments and pay links close" : "The closing line starts on the phone" });
  rows.push({ at: candles, what: "Candle lighting" });
  return rows.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * The zman the link opens after: "rabbeinu_tam" (the calendar's reopen time) or "tzeis" (nightfall). PA-24 (Dec 2,
 * 2026): "phone_reopen" is Rabbeinu Tam too, opened at the same moment the phone reopens (its reopen extra minutes, 2)
 * instead of closingLinkOpenAfterMinutes.
 */
export const closingZman = (st: St): "rabbeinu_tam" | "tzeis" => (String(st.closingLinkZman ?? "").trim() === "tzeis" ? "tzeis" : "rabbeinu_tam");

/**
 * The end time of the closing line: the chosen zman of the run's last day + the open-after minutes + the link window.
 * `opensAt` is the phone's reopen moment from the cut-off (the last day's reopen time plus its 2 minutes).
 */
export function closingEnd(opensAt: Date, st: St, windowMinutes: number): { zman: Date; end: Date } {
  const lastReopen = new Date(opensAt.getTime() - reopenExtraMinutes(st) * 60_000);
  const lastDay = localISO(lastReopen);
  const zman = shabbesEndsAt(lastDay, closingZman(st) === "tzeis" ? { ...st, reopenAfter: "tzeis" } : st) ?? lastReopen;
  const after = String(st.closingLinkZman ?? "").trim() === "phone_reopen" ? reopenExtraMinutes(st) : int(st.closingLinkOpenAfterMinutes, 1, 0, 60);
  return { zman, end: new Date(zman.getTime() + (after + windowMinutes) * 60_000) };
}

/**
 * P18 (Abraham, Dec 3, 2026, 9:48 PM and exact words 9:52 PM ET): the Yom Tov cut-off line with items saved says the
 * real weekday of the night the run ends and the real time, never a fixed "Thursday night". The run is the whole block
 * of closed days (Yom Tov into Shabbos, or Shabbos into Yom Tov): its last day's end (the hotline's own end zman, from
 * Admin), plus one hour, Eastern time in Monroe NY. Pure apart from the calendar.
 */
export const YOMTOV_WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
export function yomTovSavedUntil(opensAt: Date, st: St): { end: Date; until: Date; weekday: (typeof YOMTOV_WEEKDAYS)[number]; time: string } {
  const lastReopen = new Date(opensAt.getTime() - reopenExtraMinutes(st) * 60_000);
  const end = shabbesEndsAt(localISO(lastReopen), st) ?? lastReopen;
  const until = new Date(end.getTime() + 60 * 60_000);
  const weekday = until.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" }).toLowerCase() as (typeof YOMTOV_WEEKDAYS)[number];
  const time = until.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return { end, until, weekday, time };
}

/** Admin "Yom Tov Cut-Off Line": "closing" (today: the Yom Tov closing line, Dec 1) or "saved" (the P18 line). */
export const yomTovCutoffMode = (st: Record<string, unknown>): "closing" | "saved" => (st.yomTovCutoffLine === "saved" ? "saved" : "closing");
