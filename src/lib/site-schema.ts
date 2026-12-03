/**
 * Deep check W-05 (Dec 2, 2026): the business details in Google's structured data, editable in Admin (Website: Google
 * business details). Every default reproduces today's structured data exactly; blank optional fields are left out.
 */
export const SCHEMA_DESCRIPTION_DEFAULT =
  "Jumping Balloon (bounce house) rental in Kiryas Joel, plus laser tag, inflatable maze and paddle boat rentals for birthday parties, schools and celebrations across Orange County, NY. Reservations by phone; delivery available for an additional fee.";
export const SCHEMA_TOWN_DEFAULT = "Kiryas Joel";

export const SCHEMA_DEFAULTS = {
  siteSchemaDescription: SCHEMA_DESCRIPTION_DEFAULT,
  siteSchemaTown: SCHEMA_TOWN_DEFAULT,
  siteSchemaPriceRange: "",
  siteSchemaProfileLinks: "",
  siteSchemaMapPinOn: false,
} as const;

const mid = /\bmiddletown\b/i;

export function checkSchemaDescription(v: string): string | null {
  const t = v.trim();
  if (!t) return "Write a description (empty is not allowed; today's text is the start).";
  if (t.length > 500) return "Keep it to 500 characters or fewer.";
  if (mid.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  return null;
}
export function checkSchemaTown(v: string): string | null {
  const t = v.trim();
  if (!t) return "Write the town (today: Kiryas Joel).";
  if (t.length > 60 || /[<>]/.test(t)) return "A town name, up to 60 characters.";
  if (mid.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  return null;
}
export function checkPriceRange(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (!/^(\${1,4}|\$\d{1,5}( ?- ?\$\d{1,5})?)$/.test(t)) return "Write $ to $$$$, or a range like $150 - $600, or leave it empty.";
  return null;
}
export function checkProfileLinks(v: string): string | null {
  const ls = v.split("\n").map((l) => l.trim()).filter(Boolean);
  if (ls.length > 6) return "Up to 6 links.";
  for (const l of ls) if (!/^https:\/\/[^\s<>"]+$/.test(l)) return `"${l}": use a secure link starting with https://.`;
  return null;
}

/** The parts of the structured data that come from these settings. */
export function schemaParts(s: Record<string, unknown>, place: { latitude: number; longitude: number }) {
  const str = (k: keyof typeof SCHEMA_DEFAULTS, check: (v: string) => string | null) => {
    const v = s[k];
    return typeof v === "string" && check(v) === null ? v.trim() : (SCHEMA_DEFAULTS[k] as string);
  };
  const links = typeof s.siteSchemaProfileLinks === "string" && checkProfileLinks(s.siteSchemaProfileLinks) === null ? s.siteSchemaProfileLinks.split("\n").map((l) => l.trim()).filter(Boolean) : [];
  const price = str("siteSchemaPriceRange", checkPriceRange);
  const pin = s.siteSchemaMapPinOn === true || s.siteSchemaMapPinOn === "on" || s.siteSchemaMapPinOn === "true";
  return {
    description: str("siteSchemaDescription", checkSchemaDescription),
    town: str("siteSchemaTown", checkSchemaTown),
    ...(price ? { priceRange: price } : {}),
    ...(links.length ? { sameAs: links } : {}),
    ...(pin ? { geo: { "@type": "GeoCoordinates", latitude: place.latitude, longitude: place.longitude } } : {}),
  };
}
