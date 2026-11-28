import { getSettings } from "@/lib/settings";
import { calendarNow } from "@/lib/clock";
import { bookingLock, localISO } from "@/lib/jewish-calendar";

/**
 * The same-day delivery notice on the website (Abraham, Nov 27, 2026, 12:47 AM): the same words as the phone, the
 * after-hours version when customer service is closed (Admin hours). Null when no rental day is today. The words are
 * Admin's published version of each line, so an edit in Hotline prompts changes the phone and the website together.
 */
export async function sameDayNoticeText(eventDates: string[], at: Date = calendarNow()): Promise<string | null> {
  if (!eventDates.includes(localISO(at))) return null;
  const s = await getSettings();
  const { effectiveLine, lineOpen, loadHours } = await import("@/lib/hours-schedule");
  const hours = loadHours(s);
  // Shabbes and Yom Tov by the clock, not the whole date (as the phone, deep check 09:00 P16): on Motzei Shabbes, once
  // customer service's Saturday-night hours are open, the website shows the open version like the phone says it
  const open = effectiveLine(hours, "cs").on && lineOpen(hours, "cs", at, s) && !bookingLock(at, s as never).locked;
  // Admin's published wording, the same the phone plays (the code's original wording until one is published)
  const { liveText } = await import("@/lib/prompt-versions");
  return liveText(open ? "same_day_notice_open" : "same_day_notice_after");
}
