/**
 * Deep check W-10 (Dec 2, 2026): a "What Customers Say" section fed only from reviews Abraham pastes in. One review per
 * line:  Name or initials | stars 1-5 | the review | date (2026-11-30) | where it came from | on or off
 * Admin: Website: reviews (siteReviewsOn, Off by default; siteReviews; the section's title, a draft). Google's rating
 * data (aggregateRating) is added only while the section is on and has reviews that are on.
 */
export type Review = { name: string; stars: number; text: string; date: string; source: string; on: boolean; items: string[] };
/* W4 (Abraham, Dec 4, 2026, 11:00 AM): an optional seventh part names the rental items a review also shows on, e.g.
   "... | on | Castle Bounce House, Water Slide". Without it a review shows on the home page only, as today. */
const itemList = (v: string | undefined) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export const REVIEWS_MAX = 30;

function rows(v: string) {
  return v.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
}

export function checkReviews(v: string): string | null {
  const ls = rows(v);
  if (ls.length > REVIEWS_MAX) return `Up to ${REVIEWS_MAX} reviews.`;
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  for (const l of ls) {
    const p = l.split("|").map((x) => x.trim());
    const who = p[0] || l.slice(0, 30);
    if (p.length !== 6 && p.length !== 7) return `"${who}": write Name | stars | review | date | source | on or off (and, if you like, | the items it is about).`;
    if (!p[0] || p[0].length > 40) return `"${who}": the name or initials are 1 to 40 characters.`;
    if (!/^[1-5]$/.test(p[1])) return `"${who}": stars are a number from 1 to 5.`;
    if (p[2].length < 5 || p[2].length > 500) return `"${who}": the review is 5 to 500 characters.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p[3]) || Number.isNaN(Date.parse(`${p[3]}T12:00:00Z`))) return `"${who}": the date is written like 2026-11-30.`;
    if (!p[4] || p[4].length > 40) return `"${who}": say where the review came from (Google, a text, an email...).`;
    if (!/^(on|off)$/i.test(p[5])) return `"${who}": write on or off at the end.`;
    if (p.length === 7 && (itemList(p[6]).length > 10 || itemList(p[6]).some((x) => x.length > 80))) return `"${who}": up to 10 item names, each as in the catalog.`;
  }
  return null;
}

export function siteReviews(v: unknown): Review[] {
  if (typeof v !== "string" || !v.trim() || checkReviews(v) !== null) return [];
  return rows(v).map((l) => {
    const p = l.split("|").map((x) => x.trim());
    return { name: p[0], stars: Number(p[1]), text: p[2], date: p[3], source: p[4], on: p[5].toLowerCase() === "on", items: itemList(p[6]) };
  });
}

/** The reviews shown (section on, review on); empty = the section and the rating data are left out. */
export function shownReviews(s: Record<string, unknown>): Review[] {
  const on = s.siteReviewsOn === true || s.siteReviewsOn === "true" || s.siteReviewsOn === "on";
  return on ? siteReviews(s.siteReviews).filter((r) => r.on) : [];
}

/** Google's rating data for the business (only real reviews that are shown). */
export function reviewsJsonLd(rs: Review[]): Record<string, unknown> {
  if (!rs.length) return {};
  const avg = Math.round((rs.reduce((n, r) => n + r.stars, 0) / rs.length) * 10) / 10;
  return {
    aggregateRating: { "@type": "AggregateRating", ratingValue: avg, reviewCount: rs.length, bestRating: 5, worstRating: 1 },
    review: rs.map((r) => ({ "@type": "Review", author: { "@type": "Person", name: r.name }, datePublished: r.date, reviewBody: r.text, reviewRating: { "@type": "Rating", ratingValue: r.stars, bestRating: 5 } })),
  };
}

/** W4: the shown reviews the Owner linked to this item (capitals do not matter); empty = no reviews on its page. */
export function reviewsForItem(s: Record<string, unknown>, itemName: string): Review[] {
  const k = itemName.trim().toLowerCase();
  return shownReviews(s).filter((r) => r.items.some((x) => x.toLowerCase() === k));
}
