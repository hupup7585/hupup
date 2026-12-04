/**
 * Coverage A493 (visits per lead), Complete Rental System Appendix A. Built behind a switch by Abraham's rule
 * (Dec 3, 2026, 1:39 PM): "siteLeadPagesOn", Off = today (nothing kept about the visit).
 * On: while a visitor browses, the browser tab itself counts how many website pages they opened (in the tab's own
 * session memory, which ends when the tab closes: no cookie, nothing sent until they send a form). A contact or
 * organizations form then sends that count, and staff see "Pages seen before asking: N" in the inquiry's staff notes.
 * Question for Abraham: the Privacy Policy line about it; built around it as "siteLeadPagesPrivacyLine" (below).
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

/**
 * Abraham's open question (Dec 4, 2026): does the Privacy Policy need a line about this count? Built around it, not
 * waiting: "siteLeadPagesPrivacyLine". While the count is on, the Privacy Policy shows one line about it: the draft
 * below on preview sites only; on the live site only the Owner's own line (empty there = no line). The count itself
 * works either way ("It should work even they have questions").
 */
export const DRAFT_PRIVACY_LINE =
  "If you send us a question through our website, we may note how many of our website pages you viewed before asking. Your browser tab keeps this count until you send the form, and no cookie is used.";
export function leadPagesPrivacyLine(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): string | null {
  if (!leadPagesOn(s)) return null;
  const own = String(s.siteLeadPagesPrivacyLine ?? "").trim();
  if (env.VERCEL_ENV === "production" && !own) return null;
  return own || DRAFT_PRIVACY_LINE;
}
export function checkPrivacyLine(v: string): string | null {
  const t = String(v ?? "");
  return t.length > 400 || /[<>]|\n/.test(t) ? "One paragraph of plain words, up to 400 characters." : null;
}
