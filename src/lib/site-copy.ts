/** Abram's exact website copy. Do not paraphrase. */
export const SLOGAN = "Bringing Something Special to Every Occasion"; // Abraham, Nov 30, 2026, 12:52 AM ET (approved exact; capitals guide)
export const INTRO =
  "Make your next event unforgettable with our exciting rentals! Affordable and suitable for any party, gathering, celebration & occasion, or just because.";
export const WHY = [
  "Exciting attraction rentals",
  "Options for all types of events",
  "Convenient phone reservations",
  "Friendly customer service",
  "Delivery option available",
  "Simple booking process",
];
export const STEPS = [
  ["Step 1", "Explore", "Browse our rental categories."],
  ["Step 2", "Call", "Call us to discuss rental options, availability, and pricing."],
  ["Step 3", "Confirm", "Complete your reservation over the phone with our team."],
] as const;
/** Delivery always costs extra. Never state an amount (not supplied yet) or suggest it costs nothing. */
export const DELIVERY_FEE_NOTE = "Delivery available. Call for pricing.";
/** Website Hours (Abraham's exact lines). No holidays on the website: holiday rules live in the phone system and admin. */
/* The hours themselves come from Admin Settings (websiteHoursLines in src/lib/business-hours.ts), the same hours the
   phone line uses, so the website and the phone can never differ. */
// Abraham, Nov 19, 2026: "24 hours" (not 24/7: closed on Shabbos)
export const WEBSITE_HOURS_NOTE = "Book by phone 24 hours.";

/**
 * Display only (the words never change): keep "11:00 PM" and "Shabbes - 11:00 PM" from breaking across lines on
 * phones, by joining a time to its AM/PM and a " - " to the words on both sides with non-breaking spaces.
 */
export function keepTimesTogether(text: string): string {
  return text.replace(/ (AM|PM)\b/g, "\u00A0$1").replace(/ - /g, "\u00A0-\u00A0");
}
/** Audit Dec 4: a short range (two times) stays on one line; a long one (the season's closing words, up to 60
 *  characters) may wrap between words, so it never runs off a phone screen. */
export const rangeOnOneLine = (range: string) => range.length <= 24;

/** How It Works, under the three steps (Abraham's approved wording, exact). */
export const HOW_IT_WORKS_DELIVERY = "We deliver our rentals right to your door.";
/** Kiryas Joel box only (Abram 10:46 PM). */
export const SERVICE_AREA_DELIVERY_NOTE = "Delivery available for an additional fee.";
export const DELIVERY_FEE_SHORT = "Delivery fee applies, call for pricing.";
/**
 * Delivery charges (Abraham y, Nov 27, 2026, 10:30 AM ET), exact words, for the website and the hotline; on the website
 * each item on its own line. It replaces "Delivery fee applies, call for pricing." where delivery prices are shown.
 */
export const DELIVERY_CHARGES = {
  title: "Delivery charges, one charge per order:",
  lines: [
    "Bounce houses: $10 in Kiryas Joel, $15 outside Kiryas Joel.",
    "Laser tag: $15 in Kiryas Joel, $20 outside Kiryas Joel.",
    "Paddle boats: $10 in Kiryas Joel, $15 outside, plus $5 for each extra boat.",
    "Ocean balls: free delivery.",
    "Orders with laser tag pay the laser tag price.",
  ],
} as const;

/** "$10", "$12.50" (website prices, whole dollars without cents). */
const usd = (c: number) => `$${c % 100 === 0 ? c / 100 : (c / 100).toFixed(2)}`;

/**
 * The delivery charges list (Abraham's approved words, Nov 27, 2026) with the prices from Admin > Delivery settings
 * (phone work board, website item 4): at today's prices it is exactly DELIVERY_CHARGES; a price changed in Admin shows
 * on the website at once. The extra-boat part is left out when the Owner switched extra boats off.
 */
export function deliveryChargeLines(p: { bounce: { kj: number; out: number }; laser: { kj: number; out: number }; paddle: { kj: number; out: number }; extraBoat: number }) {
  return {
    title: DELIVERY_CHARGES.title,
    lines: [
      `Bounce houses: ${usd(p.bounce.kj)} in Kiryas Joel, ${usd(p.bounce.out)} outside Kiryas Joel.`,
      `Laser tag: ${usd(p.laser.kj)} in Kiryas Joel, ${usd(p.laser.out)} outside Kiryas Joel.`,
      p.extraBoat > 0 ? `Paddle boats: ${usd(p.paddle.kj)} in Kiryas Joel, ${usd(p.paddle.out)} outside, plus ${usd(p.extraBoat)} for each extra boat.` : `Paddle boats: ${usd(p.paddle.kj)} in Kiryas Joel, ${usd(p.paddle.out)} outside.`,
      DELIVERY_CHARGES.lines[3],
      DELIVERY_CHARGES.lines[4],
    ],
  };
}

/**
 * WF-31 (Main's plan, Dec 3, 2026): while the two-zone delivery fee is on, the website shows the Owner's own words
 * (Admin: Two-Zone Fee: Website Delivery Charges Words), {kj} and {area} filled from Delivery settings. Empty words =
 * no list (never the per-item prices that no longer apply, and never words Abraham has not written).
 */
export function twoZoneChargeLines(words: unknown, kjCents: number, areaCents: number): { title: string; lines: string[] } {
  const all = String(words ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\{kj\}/g, usd(kjCents)).replace(/\{area\}/g, usd(areaCents)).trim())
    .filter(Boolean);
  return all.length ? { title: all[0], lines: all.slice(1) } : { title: "", lines: [] };
}

export const FINAL_CTA_TITLE = "Ready to Make Your Event Special?"; // capitals guide (Nov 30, 2026): Title Case, no ALL CAPS
export const FINAL_CTA_TEXT = "Contact Hup Up Attractions today to explore our rental options and reserve your attraction.";

/** Service area from Abram (exact wording). Main area first; the rest are secondary. */
export const SERVICE_AREA = {
  mainLabel: "Main service area:",
  main: "Kiryas Joel",
  /** Town of Palm Tree is the same place as Kiryas Joel (the town's official name), not a second area. */
  mainSub: "Town of Palm Tree, Orange County, NY",
  officialName: "Town of Palm Tree",
  alsoTitle: "We also deliver to these nearby towns:",
  also: ["Monroe", "Blooming Grove", "Woodbury and Highland Mills", "Chester", "Harriman", "Washingtonville"],
  region: "Orange County, NY",
} as const;

/** Individual place names for search engines (combined names split, nothing added). */
export function serviceAreaPlaces(area: { main: string; also: readonly string[] } = SERVICE_AREA): string[] {
  return [area.main, ...area.also.flatMap((n) => n.split(" and ").map((s) => s.trim()))];
}

/** Keep the business name on one line wherever text wraps ("Why Choose / Hup Up Attractions"). */
export const BUSINESS_NAME_NB = "Hup Up Attractions";
export function keepName(text: string): string {
  return text.replaceAll("Hup Up Attractions", BUSINESS_NAME_NB);
}

/** Keep the last two words of a label together so a wrapped label never ends with one lonely word. */
export function noLonelyWord(text: string): string {
  const i = text.lastIndexOf(" ");
  return i > 0 ? `${text.slice(0, i)} ${text.slice(i + 1)}` : text;
}

/**
 * Exact line breaks Abram chose for specific Why Choose labels (used whenever the label
 * needs two lines; on wide screens it still fits on one). Each part is kept unbreakable.
 */
export const WHY_LINE_BREAKS: Record<string, [string, string]> = {
  "Options for all types of events": ["Options for", "all types of events"], // Abram 10:51 PM
};

/** Labels Abram wants on exactly these two rows at every width (Abram Nov 4, 2:08 PM). */
export const WHY_FORCED_LINES: Record<string, [string, string]> = {
  "Delivery option available": ["Delivery", "option available"],
};

/** The two fixed rows for a label, or null when it wraps naturally. */
export function whyRows(text: string): [string, string] | null {
  const rows = WHY_FORCED_LINES[text];
  return rows ? [rows[0], rows[1].replace(/ /g, "\u00A0")] : null;
}

export function whyLabel(text: string): string {
  const parts = WHY_LINE_BREAKS[text];
  if (!parts) return noLonelyWord(text);
  return parts.map((p) => p.replace(/ /g, " ")).join(" ");
}

/** Abraham X: the service area opens Google Maps (new tab). */
export const SERVICE_AREA_MAP_URL = "https://www.google.com/maps/search/?api=1&query=Kiryas%20Joel%2C%20NY";

/** Under Our Rentals (Abraham, Phone Menu v3, approved word for word). The address is a mailto link with the subject filled in. */
export const CATALOG_LINE = { before: "Want our catalog? Email ", email: "info@hupupattractions.com", after: " with the subject Catalog, and we'll send it right back." };
