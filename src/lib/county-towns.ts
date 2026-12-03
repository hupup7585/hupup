import { countyTowns, fullCountyTowns } from "@/lib/books-settings";

/** The towns of each county the business delivers to (sales tax by county). No database: pricing uses it too. */
export const COUNTY_TOWNS: Record<string, string[]> = {
  Orange: ["kiryas joel", "palm tree", "monroe", "harriman", "chester", "woodbury", "central valley", "highland mills", "goshen", "middletown", "newburgh", "new windsor", "warwick", "washingtonville", "blooming grove", "florida", "port jervis", "walden", "montgomery", "cornwall", "tuxedo", "greenwood lake", "pine bush", "south blooming grove", "salisbury mills", "mountainville", "campbell hall", "otisville", "slate hill"],
  Rockland: ["monsey", "spring valley", "new city", "suffern", "airmont", "pomona", "nanuet", "haverstraw", "stony point", "pearl river", "new square", "kaser", "wesley hills", "chestnut ridge", "hillburn", "sloatsburg", "nyack", "valley cottage", "congers", "tappan", "orangeburg", "blauvelt", "west nyack", "garnerville", "thiells", "montebello", "new hempstead", "viola"],
  Sullivan: ["monticello", "woodridge", "south fallsburg", "fallsburg", "liberty", "loch sheldrake", "kiamesha lake", "bloomingburg", "wurtsboro", "rock hill", "mountaindale", "hurleyville", "swan lake"],
};
/** Marks a town list that replaces the built-in one (Books deep check B-08): not a county, never listed as one. */
export const REPLACES_BUILT_IN = Symbol("replaces the built-in towns");

/**
 * The towns the Owner added (Bookkeeping, Settings). Books deep check B-08 (Dec 3, 2026): when the Owner edited the
 * whole list (Books Options, Towns and Their Counties), that list replaces the built-in one, with the added towns on top.
 */
export function countyListFor(st: Record<string, unknown> | null | undefined): Record<string, string[]> {
  const extra = countyTowns(st);
  const full = fullCountyTowns(st);
  if (!full) return extra;
  const out: Record<string, string[]> = { ...full };
  for (const [c, towns] of Object.entries(extra)) out[c] = [...new Set([...(out[c] ?? []), ...towns])];
  return Object.assign(out, { [REPLACES_BUILT_IN]: true });
}

export function countyFor(address: string | null | undefined, extra: Record<string, string[]> = {}): string {
  const a = ` ${(address ?? "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ")} `;
  // Deep check Nov 30 21:00 E4: the town is the LAST town name in the address (it follows the street), so "12 Monroe
  // Ave, Spring Valley" is Rockland, not Orange from the street's name
  let best: { county: string; end: number } | null = null;
  // Books audit Dec 2, 2026: plus the towns the Owner added in Bookkeeping, Settings (booksCountyTowns)
  const all: [string, string[]][] = [...Object.entries((extra as { [REPLACES_BUILT_IN]?: boolean })[REPLACES_BUILT_IN] ? {} : COUNTY_TOWNS), ...Object.entries(extra)];
  for (const [county, towns] of all)
    for (const t of towns) {
      const i = a.lastIndexOf(` ${t} `);
      if (i >= 0 && (!best || i + t.length > best.end)) best = { county, end: i + t.length };
    }
  return best?.county ?? "Orange (check)";
}
