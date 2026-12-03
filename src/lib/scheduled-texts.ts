import { dayStartNY } from "@/lib/short-notice-alert";

/**
 * New-plan item A39 (Complete Rental System A-39, Dec 3, 2026): the Owner can choose when a typed text goes out
 * (Messages > reply box > "Send At", only while scheduledTextsOn is on; off = sent at once, as today). The text is kept
 * as a held text and goes out by itself at that time; it is checked again for STOP and consent when it goes, and a
 * time during Shabbos or Yom Tov waits until after, as held texts always do.
 */
export const SCHEDULE_MAX_DAYS = 60;

/** "2026-12-08T14:30" typed in New York time -> the moment, or null when not a whole date and time. */
export function nyLocalToDate(v: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [, day, hh, mm] = m;
  if (Number(hh) > 23 || Number(mm) > 59) return null;
  const start = dayStartNY(day);
  if (Number.isNaN(start.getTime())) return null;
  return new Date(start.getTime() + (Number(hh) * 60 + Number(mm)) * 60_000); // daylight-saving change days: within the hour
}

/** null when fine, else what is wrong with the time chosen. */
export function checkSendAt(at: Date | null, now = new Date()): string | null {
  if (!at) return "Choose a date and time to send it, or leave Send At empty to send now.";
  if (at.getTime() <= now.getTime() + 60_000) return "Choose a time at least a minute from now, or leave Send At empty to send now.";
  if (at.getTime() > now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000) return `Choose a time within ${SCHEDULE_MAX_DAYS} days.`;
  return null;
}
