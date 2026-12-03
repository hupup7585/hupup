/**
 * Coverage A716 (show the visitor's city) and A710 (guidance for visitors from outside the area, for example from an
 * ad), Complete Rental System Appendix A p47, built as a switch (Abraham, Dec 3, 2026, 2:52 PM). Off by default
 * ("siteVisitorCityOn"): nothing about the visitor's place is shown, as today.
 * On: the home page asks /api/visitor-city, which reads only the town Vercel already sends with every request (nothing
 * is saved, no cookie, no exact location). A visitor in a served town sees the "inArea" line with the town's name; one
 * from elsewhere sees the "outArea" line (where we deliver). Middletown is never named (the line is left out).
 * The two lines are new customer words: DRAFT until Abraham approves them ("siteVisitorCityWords"); without them
 * nothing shows on the live site. Client-safe (no server imports).
 */
export type CityWords = { inArea: string; outArea: string };
export const DRAFT_CITY_WORDS: CityWords = {
  inArea: "Good news: we deliver to {town}.",
  outArea: "We deliver in Orange County, New York. Please see our Service Area, or call us to ask.",
};
export const CITY_WORD_NAMES = Object.keys(DRAFT_CITY_WORDS) as (keyof CityWords)[];

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseCityWords(text: unknown): Partial<CityWords> {
  const out: Partial<CityWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (CITY_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof CityWords] = m[2];
  }
  return out;
}
export function checkCityWords(text: string): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(CITY_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${CITY_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 200 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 200 characters.`;
    if (m[1] === "inArea" && !m[2].includes("{town}")) return '"inArea": put {town} where the town name goes.';
  }
  return null;
}

export function visitorCityWords(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): CityWords | null {
  if (!on(s.siteVisitorCityOn)) return null;
  const own = parseCityWords(s.siteVisitorCityWords);
  if (env.VERCEL_ENV === "production" && CITY_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_CITY_WORDS, ...own };
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z]+/g, " ").trim();

/** The line for one visitor, or null (no town known, Middletown, or Off). Towns = the Service Area list as shown. */
export function cityLine(town: string | null | undefined, towns: readonly string[], w: CityWords | null): string | null {
  const t = String(town ?? "").trim();
  if (!w || !t || t.length > 60 || /\bmiddletown\b/i.test(t)) return null;
  const served = towns.flatMap((x) => x.split(" and ")).map(norm).filter(Boolean);
  const hit = served.find((x) => x === norm(t));
  if (hit) {
    const name = towns.flatMap((x) => x.split(" and ")).map((x) => x.trim()).find((x) => norm(x) === hit)!;
    return w.inArea.replace("{town}", name);
  }
  return w.outArea;
}
