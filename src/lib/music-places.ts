/**
 * New plan 9B (Abraham, Dec 2, 2026): the rules for each music place, kept in one setting (musicPlaceRules, JSON) and
 * edited on the Music page (Owner only; every save has history and Undo in All settings). Blank = today's behavior:
 * the songs in the order chosen, no shuffle.
 * The songs themselves stay in the place's own setting (musicStaffWait, musicPayConnect).
 */
export type PlaceRule = {
  /** Item 13: play the chosen songs in a random order (a different song each time one ends). */
  shuffle?: boolean;
};
export type PlaceRules = Record<string, PlaceRule>;

const obj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** The rules as saved; anything unreadable is left out (that place keeps today's behavior). */
export function parsePlaceRules(text: unknown): PlaceRules {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? "").trim() || "{}");
  } catch {
    return {};
  }
  if (!obj(raw)) return {};
  const out: PlaceRules = {};
  for (const [place, r] of Object.entries(raw)) {
    if (!/^[a-z0-9-]{1,40}$/.test(place) || !obj(r)) continue;
    const rule: PlaceRule = {};
    if (r.shuffle === true) rule.shuffle = true;
    out[place] = rule;
  }
  return out;
}

export function placeRule(settings: Record<string, unknown>, place: string): PlaceRule {
  return parsePlaceRules(settings.musicPlaceRules)[place] ?? {};
}

/** The next song position after `pos` of `count` songs: in order, or (shuffle) any other song. */
export function nextSongPos(pos: number, count: number, shuffle: boolean, rand: () => number = Math.random): number {
  if (count <= 1) return 0;
  if (!shuffle) return (pos + 1) % count;
  const other = Math.floor(rand() * (count - 1)); // 0 .. count-2, skipping the song that just ended
  return other >= pos ? other + 1 : other;
}
