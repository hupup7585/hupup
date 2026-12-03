/**
 * Long list item 8 (Abraham, Dec 2, 2026, 8:20 PM ET): the booking addresses people type (/book, /booking, /reserve,
 * /order). The website has no online booking (reservations by phone), so today they show the "temporarily unavailable"
 * page. The Owner picks in Admin where they go instead; every choice uses only pages and words already on the site.
 */
export const BOOK_PATHS = ["book", "booking", "reserve", "order"] as const;
export const BOOK_TARGETS = ["unavailable", "home", "contact", "rentals"] as const;
export type BookTarget = (typeof BOOK_TARGETS)[number];
export const BOOK_TARGET_DEFAULT: BookTarget = "unavailable";

/** Where a booking address goes: null = the "temporarily unavailable" page (today). */
export function bookTargetHref(v: unknown): string | null {
  const t = (BOOK_TARGETS as readonly string[]).includes(String(v)) ? (v as BookTarget) : BOOK_TARGET_DEFAULT;
  return t === "home" ? "/#top" : t === "contact" ? "/#contact" : t === "rentals" ? "/#rentals" : null;
}
