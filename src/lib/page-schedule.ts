import { isValidISO, todayISO } from "@/lib/dates";

/**
 * New plan P1-15 (Website-First p5 3.3; Dec 3, 2026): publish and unpublish dates for the Owner's own pages. Off by
 * default (sitePageScheduleOn): every page that is on shows, as today. On: a page listed in sitePageSchedule shows only
 * from its start date to its end date (New York days, both included); a page not listed shows as before. One per line:
 *     chanukah | 2026-12-10 | 2027-01-02
 * Write - for no end date. The page must still be on in the pages list; a date never turns on a page that is off.
 * (Announcements and closures already have their own dates.)
 */
export type PageWindow = { slug: string; start: string; end: string | null };

export function parsePageSchedule(v: unknown): PageWindow[] {
  return String(v ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p.length === 3 && p[0] && isValidISO(p[1]) && (p[2] === "-" || isValidISO(p[2])))
    .map(([slug, start, end]) => ({ slug, start, end: end === "-" ? null : end }));
}

export function checkPageSchedule(v: string): string | null {
  const lines = String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > 20) return "Up to 20 lines.";
  const seen = new Set<string>();
  for (const l of lines) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 3) return `"${l.slice(0, 40)}": write page name | start date | end date (or - for no end).`;
    const [slug, s, e] = p;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return `"${slug}": the page name as in its address (/p/name).`;
    if (seen.has(slug)) return `"${slug}" is listed twice.`;
    seen.add(slug);
    if (!isValidISO(s) || (e !== "-" && !isValidISO(e))) return `"${slug}": write the dates as year-month-day, for example 2026-12-10 (or - for no end).`;
    if (e !== "-" && e < s) return `"${slug}": the end date is before the start date.`;
  }
  return null;
}

/** Whether a page that is on shows today (New York). */
export function pageShownNow(s: Record<string, unknown>, slug: string, now = new Date()): boolean {
  if (!(s.sitePageScheduleOn === true || s.sitePageScheduleOn === "on" || s.sitePageScheduleOn === "true")) return true;
  const w = parsePageSchedule(s.sitePageSchedule).find((x) => x.slug === slug);
  if (!w) return true;
  const today = todayISO(now);
  return w.start <= today && (w.end === null || today <= w.end);
}
