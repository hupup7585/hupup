/**
 * New plan 9B (Abraham, Dec 2, 2026): the rules for each music place, kept in one setting (musicPlaceRules, JSON) and
 * edited on the Music page (Owner only; every save has history and Undo in All settings). Blank = today's behavior:
 * the songs in the order chosen, no shuffle.
 * The songs themselves stay in the place's own setting (musicStaffWait, musicPayConnect).
 */
export type PlaceRule = {
  /** Item 13: play the chosen songs in a random order (a different song each time one ends). */
  shuffle?: boolean;
  /** Item 14: volume in percent per song (track id); missing = 100 (as uploaded). */
  volumes?: Record<string, number>;
};
/** Item 14: the volume range in percent (above 100 can distort loud songs; 100 = as uploaded). */
export const VOLUME_MIN = 10;
export const VOLUME_MAX = 200;
export const okVolume = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= VOLUME_MIN && (n as number) <= VOLUME_MAX;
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
    if (obj(r.volumes)) {
      const v = Object.fromEntries(Object.entries(r.volumes).filter(([id, n]) => /^\d+$/.test(id) && okVolume(n) && n !== 100));
      if (Object.keys(v).length) rule.volumes = v as Record<string, number>;
    }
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

/** Item 14: one song's volume at a place (100 when not set). */
export const songVolume = (rule: PlaceRule, trackId: number): number => rule.volumes?.[String(trackId)] ?? 100;

/**
 * Item 14: a phone-quality WAV (16-bit) at another volume. Every sample is multiplied and kept within the 16-bit range;
 * 100 returns the same bytes.
 */
export function scaleWav(bytes: Uint8Array, percent: number): Uint8Array {
  if (percent === 100) return bytes;
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  // the "data" chunk (our pieces have it at byte 36; found by name so any plain WAV works)
  let at = 12;
  while (at + 8 <= out.length) {
    const id = String.fromCharCode(out[at], out[at + 1], out[at + 2], out[at + 3]);
    const len = view.getUint32(at + 4, true);
    if (id === "data") {
      const end = Math.min(out.length, at + 8 + len);
      for (let i = at + 8; i + 1 < end; i += 2) view.setInt16(i, Math.max(-32768, Math.min(32767, Math.round((view.getInt16(i, true) * percent) / 100))), true);
      return out;
    }
    at += 8 + len + (len % 2);
  }
  return bytes; // no sound data found: as uploaded
}
