import { bookingLock } from "@/lib/jewish-calendar";

/**
 * Q59 (Abraham, Dec 1, 2026, 10:32 PM ET): staff texts and info@ emails typed in Admin during Shabbos or Yom Tov are
 * held and sent automatically after the pause. The pause runs from 15 minutes before candle lighting until 10 minutes
 * after havdalah (the time the hotline opens again after Shabbos or the last Yom Tov day), Monroe NY 10950, with
 * Admin's calendar settings. The message shows "Held until after Shabbos/Yom Tov".
 */
export const PAUSE_BEFORE_MIN = 15;
export const PAUSE_AFTER_MIN = 10;
export const HELD_LABEL = "Held until after Shabbos/Yom Tov";

type CalendarSettings = Parameters<typeof bookingLock>[1];
export type Pause = { paused: boolean; until: Date | null };

export function staffPause(now: Date = new Date(), s?: CalendarSettings): Pause {
  const lockAt = (t: Date) => (s ? bookingLock(t, s) : bookingLock(t));
  const after = (opens: Date | null) => (opens ? new Date(opens.getTime() + PAUSE_AFTER_MIN * 60_000) : null);
  const cur = lockAt(now);
  if (cur.locked) return { paused: true, until: after(cur.opensAt) };
  const ahead = lockAt(new Date(now.getTime() + PAUSE_BEFORE_MIN * 60_000));
  if (ahead.locked) return { paused: true, until: after(ahead.opensAt) };
  const back = lockAt(new Date(now.getTime() - PAUSE_AFTER_MIN * 60_000));
  const end = back.locked ? after(back.opensAt) : null;
  if (end && now < end) return { paused: true, until: end };
  return { paused: false, until: null };
}

/** The pause right now, with Admin's calendar settings. */
export async function staffPauseNow(now: Date = new Date()): Promise<Pause> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return staffPause(now, (await getSettings()) as unknown as CalendarSettings);
  } catch {
    return staffPause(now);
  }
}

/** "Held until after Shabbos/Yom Tov. It goes out by itself at Sat, Dec 5, 9:02 PM." */
export function heldNotice(until: Date | null): string {
  if (!until) return `${HELD_LABEL}. It goes out by itself after the pause.`;
  const when = until.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${HELD_LABEL}. It goes out by itself at ${when}.`;
}
