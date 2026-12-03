import { isValidISO, todayISO } from "@/lib/dates";

/**
 * New plan P1-10 (Website-First p3 A, Customer App p1; Dec 3, 2026): seasonal announcements on the home page, each
 * with its own start and end date, so it shows and goes away by itself. Off by default (siteAnnouncementsOn); the list
 * is the Owner's own words (saved with his approval). One per line:
 *     2026-12-20 | 2027-01-02 | Book early for Chanukah parties.
 * Dates are New York days, both included. Only the first one showing today is used.
 */
export type Announcement = { start: string; end: string; text: string };
export const ANNOUNCEMENTS_MAX = 20;

export function parseAnnouncements(v: string): Announcement[] {
  return String(v ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p.length === 3 && p[2])
    .map(([start, end, text]) => ({ start, end, text }));
}

export function checkAnnouncements(v: string): string | null {
  const lines = String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > ANNOUNCEMENTS_MAX) return `Up to ${ANNOUNCEMENTS_MAX} announcements.`;
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  for (const l of lines) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 3) return `"${l.slice(0, 40)}": write start date | end date | words.`;
    const [s, e, t] = p;
    if (!isValidISO(s) || !isValidISO(e)) return `"${l.slice(0, 40)}": write the dates as year-month-day, for example 2026-12-20.`;
    if (e < s) return `"${t.slice(0, 40)}": the end date is before the start date.`;
    if (!t || t.length > 200) return `"${t.slice(0, 40) || l.slice(0, 40)}": the words are 1 to 200 characters.`;
  }
  return null;
}

/** The announcement showing today (New York), or null. */
export function announcementNow(s: Record<string, unknown>, now = new Date()): string | null {
  if (!(s.siteAnnouncementsOn === true || s.siteAnnouncementsOn === "on" || s.siteAnnouncementsOn === "true")) return null;
  const today = todayISO(now);
  return parseAnnouncements(String(s.siteAnnouncements ?? "")).find((a) => a.start <= today && today <= a.end)?.text ?? null;
}

/**
 * New plan P1-12 (Website-First p4 I; Dec 3, 2026). CONFLICT with Abraham's decision "No holidays on the website (the
 * phone system handles them)": today stays (no closures shown); the document's version is a switch, OFF. When on, each
 * closure line (same form: start date | end date | words) shows in the hours list only between its dates, and an
 * after-hours line (the Owner's words) shows under the hours.
 */
export function closuresNow(s: Record<string, unknown>, now = new Date()): string[] {
  if (!(s.siteClosuresOn === true || s.siteClosuresOn === "on" || s.siteClosuresOn === "true")) return [];
  const today = todayISO(now);
  return parseAnnouncements(String(s.siteClosures ?? "")).filter((a) => a.start <= today && today <= a.end).map((a) => a.text);
}
export const afterHoursLine = (s: Record<string, unknown>): string | null => {
  if (!(s.siteClosuresOn === true || s.siteClosuresOn === "on" || s.siteClosuresOn === "true")) return null;
  return String(s.siteAfterHoursLine ?? "").trim() || null;
};
