/**
 * Home page sections as a list (Abraham, Dec 2, 2026, website plan item 67: "home sections reorder and on/off"). One
 * section per line in the order shown; "off" after a section's name hides it. With nothing published the home page is
 * exactly today's: every section on, in today's order (R5).
 *
 * Locked, and said so in Admin (R7): the top of the page stays first and on (it holds the page's one main heading, which
 * Google needs, and the Call to Book button); Stay Informed stays last (it sits above the footer), on or off.
 */
export const HOME_SECTIONS = [
  { key: "top", name: "Top of the page (slogan and Call to Book)" },
  { key: "rentals", name: "Our Rentals" },
  { key: "why", name: "Why Choose Hup Up Attractions" },
  { key: "reviews", name: "What Customers Say (reviews; shows only when turned on in Website: reviews)" },
  { key: "how", name: "How It Works" },
  { key: "area", name: "Service Area" },
  { key: "call", name: "Yellow call band" },
  { key: "hours", name: "Our Hours" },
  { key: "contact", name: "Contact Us" },
  { key: "stay", name: "Stay Informed" },
] as const;
export type HomeSectionKey = (typeof HOME_SECTIONS)[number]["key"];
const KEYS = HOME_SECTIONS.map((s) => s.key) as readonly string[];

export const HOME_SECTIONS_DEFAULT = KEYS.join("\n");

export type HomeSection = { key: HomeSectionKey; on: boolean };

function lines(v: string): { key: string; off: boolean }[] {
  return v
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^([a-z]+)(?:\s+(off|on))?$/);
      return m ? { key: m[1], off: m[2] === "off" } : { key: l, off: false };
    });
}

/** The check for the setting, in plain words (null = fine). */
export function checkHomeSections(v: string): string | null {
  const ls = lines(v);
  const bad = ls.find((l) => !KEYS.includes(l.key));
  if (bad) return `"${bad.key}" is not a section. Use: ${KEYS.join(", ")}, each on its own line (add "off" to hide one).`;
  const seen = new Set<string>();
  for (const l of ls) {
    if (seen.has(l.key)) return `"${l.key}" is listed twice.`;
    seen.add(l.key);
  }
  if (ls[0]?.key !== "top") return "The top of the page must stay first (it holds the page's main heading and Call to Book).";
  if (ls[0].off) return "The top of the page cannot be turned off (it holds the page's main heading and Call to Book).";
  const stay = ls.findIndex((l) => l.key === "stay");
  if (stay !== -1 && stay !== ls.length - 1) return "Stay Informed stays last (it sits above the footer); it can be turned off.";
  return null;
}

/** The sections in the order shown, each on or off; a section left out of the list is added at its usual place, on. */
export function homeSections(v: unknown): HomeSection[] {
  const raw = typeof v === "string" && checkHomeSections(v) === null ? v : HOME_SECTIONS_DEFAULT;
  const ls = lines(raw);
  const out: HomeSection[] = ls.map((l) => ({ key: l.key as HomeSectionKey, on: !l.off }));
  for (const k of KEYS) {
    if (out.some((s) => s.key === k)) continue;
    const at = k === "stay" ? out.length : Math.min(out.length, KEYS.indexOf(k));
    out.splice(at, 0, { key: k as HomeSectionKey, on: true });
  }
  // stay last, top first and on (kept even if a stored value was edited by hand)
  const stay = out.findIndex((s) => s.key === "stay");
  if (stay !== out.length - 1) out.push(...out.splice(stay, 1));
  return out;
}

export const homeSectionName = (k: string) => HOME_SECTIONS.find((s) => s.key === k)?.name ?? k;

/** Where each home section starts on the page (the menu's /#... links); the top, why, call band and Stay Informed have none. */
export const SECTION_ANCHORS: Partial<Record<HomeSectionKey, string>> = { rentals: "rentals", reviews: "reviews", how: "how-it-works", area: "service-area", hours: "hours", contact: "contact" };

/**
 * The menu without links to home sections that are off (audit Dec 3, 2026): a link like /#hours would go nowhere while
 * Our Hours is hidden. Every other link stays as it is; nothing is hidden while all sections are on (today).
 */
export function navWithoutHidden(nav: readonly (readonly [string, string])[], v: unknown): [string, string][] {
  const off = new Set(homeSections(v).filter((x) => !x.on).map((x) => SECTION_ANCHORS[x.key]).filter(Boolean) as string[]);
  return nav.filter(([, h]) => !(h.startsWith("/#") && off.has(h.slice(2)))).map(([l, h]) => [l, h]);
}
