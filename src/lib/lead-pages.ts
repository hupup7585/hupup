/**
 * Coverage A493 (visits per lead), Complete Rental System Appendix A. Built behind a switch by Abraham's rule
 * (Dec 3, 2026, 1:39 PM): "siteLeadPagesOn", Off = today (nothing kept about the visit).
 * On: while a visitor browses, the browser tab itself counts how many website pages they opened (in the tab's own
 * session memory, which ends when the tab closes: no cookie, nothing sent until they send a form). A contact or
 * organizations form then sends that count, and staff see "Pages seen before asking: N" in the inquiry's staff notes.
 * Question for Abraham: the Privacy Policy may need a line about it before it is switched on (his words).
 * Client-safe.
 */
export const LEAD_PAGES_KEY = "hu-pages-seen";
const on = (v: unknown) => v === true || v === "true" || v === "on";
export const leadPagesOn = (s: Record<string, unknown>) => on(s.siteLeadPagesOn);

/** The count a form sent: a whole number 1 to 500, else null. */
export function pagesSeen(v: unknown): number | null {
  const t = String(v ?? "").trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 500 ? n : null;
}
export const pagesNote = (n: number) => `Pages seen on the website before asking: ${n}.`;
