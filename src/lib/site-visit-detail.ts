/**
 * Coverage A492 (click tracking) and A383 (SEO heat map), Complete Rental System Appendix A. Built behind a switch by
 * Abraham's rule (Dec 3, 2026, 1:39 PM): "siteVisitDetailOn", Off = today's four daily totals only.
 * On (and only while "Count website visits" is on, on the live site): the same cookie-free counter also keeps, per day,
 * how many views each website page had and which links and buttons were tapped (by where they go, never who tapped).
 * Admin's home shows them as a page map (the busiest pages with a bar each) and the top taps. Nothing about the
 * visitor is sent or kept. Free: no outside service. A full heat map of where people click on a page (a paid service
 * such as Hotjar) is not added; the free Microsoft Clarity option is "siteClarityId" (site-analytics.ts, after Accept only). Question for Abraham.
 * Client-safe helpers here; the saving is in site-visits.ts.
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";
export const visitDetailOn = (s: Record<string, unknown>) => on(s.siteVisitDetailOn);

/** A page path as counted: our own pages only, without the query, at most 80 characters; null = not counted. */
export function countedPath(v: unknown): string | null {
  const p = String(v ?? "").split(/[?#]/)[0].trim();
  if (!p.startsWith("/") || p.startsWith("//") || p.length > 80) return null;
  if (/^\/(admin|pay|paid|invoice|unsubscribe|api)(\/|$)/.test(p)) return null;
  if (!/^\/[A-Za-z0-9/_.-]*$/.test(p)) return null;
  return p.replace(/\/+$/, "") || "/";
}
/** Where a tapped link goes, as counted: our own page, "phone", "text", "email" or "other website"; null = not counted. */
export function countedTarget(href: unknown): string | null {
  const h = String(href ?? "").trim();
  if (/^tel:/i.test(h)) return "phone";
  if (/^sms:/i.test(h)) return "text";
  if (/^mailto:/i.test(h)) return "email";
  if (/^https?:\/\//i.test(h)) return "other website";
  if (h.startsWith("#")) return null;
  return countedPath(h);
}
export const DETAIL_PREFIX = { page: "page:", click: "click:" } as const;
/** At most this many different pages (and, separately, tapped links) are counted a day (audit Dec 3). */
export const DETAIL_KINDS_PER_DAY = 300;
