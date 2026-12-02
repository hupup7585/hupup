/**
 * New plan 9B (Abraham, Dec 2, 2026): the rules for each music place, kept in one setting (musicPlaceRules, JSON) and
 * edited on the Music page (Owner only; every save has history and Undo in All settings). Blank = today's behavior:
 * the songs in the order chosen, no shuffle.
 * The songs themselves stay in the place's own setting (musicStaffWait, musicPayConnect).
 */
export type PlaceRule = {
  /** Item 16: the place's name on the Music page (missing = the built-in name). */
  name?: string;
  /** Item 16: turned off: no music there (waiting for staff rings; the payment line is dialed without music). */
  off?: boolean;
  /** Item 16: a place the Owner added. It is not hooked into the phone until Claude connects it. */
  custom?: boolean;
  /** Item 16: an added place's songs, in order (built-in places keep theirs in their own setting). */
  songs?: number[];
  /** Item 13: play the chosen songs in a random order (a different song each time one ends). */
  shuffle?: boolean;
  /** Item 14: volume in percent per song (track id); missing = 100 (as uploaded). */
  volumes?: Record<string, number>;
  /** Item 15: "radio" (today: callers waiting together hear the same music) or "start" (each caller from the start song). */
  style?: "radio" | "start";
  /** Item 15: the song a caller hears first with "start" (a track id; missing = the first song in the order). */
  startSong?: number;
  /** Item 15: seconds of quiet before the music starts (0 = at once). */
  startAfter?: number;
  /** Item 15: minutes of music before the wait ends (0 = no limit of its own); staff waits only. */
  stopAfter?: number;
  /** Item 15: the recording slot played when that limit ends the wait, before the line's voicemail (missing = none). */
  stopLine?: string;
  /** Item 15: a recording slot played between songs (missing = none)... */
  betweenLine?: string;
  /** ...at most once every this many minutes. */
  betweenEvery?: number;
};
/** Item 16: a place name's longest length, and the most added places. */
export const PLACE_NAME_MAX = 60;
export const CUSTOM_PLACES_MAX = 20;
/** Item 16: a new place's id (letters and digits; never a built-in id). */
export const newPlaceId = (now = Date.now()) => `p${now.toString(36)}`;
/** Item 15: limits for the numbers (Music page checks them; anything outside is left out). */
export const START_AFTER_MAX = 120;
export const STOP_AFTER_MAX = 60;
export const BETWEEN_EVERY_MIN = 1;
export const BETWEEN_EVERY_MAX = 30;
/** Item 15: places where the music may end the wait. The payment line's wait has its own fixed limit (item 17). */
export const STOP_PLACES = ["staff"] as const;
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
    if (typeof r.name === "string" && r.name.trim()) rule.name = r.name.trim().slice(0, PLACE_NAME_MAX);
    if (r.off === true) rule.off = true;
    if (r.custom === true) rule.custom = true;
    if (Array.isArray(r.songs)) {
      const songs = r.songs.filter((n): n is number => Number.isInteger(n) && (n as number) > 0);
      if (songs.length) rule.songs = songs;
    }
    if (r.shuffle === true) rule.shuffle = true;
    if (obj(r.volumes)) {
      const v = Object.fromEntries(Object.entries(r.volumes).filter(([id, n]) => /^\d+$/.test(id) && okVolume(n) && n !== 100));
      if (Object.keys(v).length) rule.volumes = v as Record<string, number>;
    }
    if (r.style === "start") rule.style = "start";
    if (Number.isInteger(r.startSong) && (r.startSong as number) > 0) rule.startSong = r.startSong as number;
    const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : undefined);
    const slot = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,80}$/.test(v) && v !== "none" ? v : undefined);
    if (int(r.startAfter, 1, START_AFTER_MAX)) rule.startAfter = r.startAfter as number;
    if (int(r.stopAfter, 1, STOP_AFTER_MAX) && (STOP_PLACES as readonly string[]).includes(place)) rule.stopAfter = r.stopAfter as number;
    if (slot(r.stopLine)) rule.stopLine = r.stopLine as string;
    if (slot(r.betweenLine) && int(r.betweenEvery, BETWEEN_EVERY_MIN, BETWEEN_EVERY_MAX)) {
      rule.betweenLine = r.betweenLine as string;
      rule.betweenEvery = r.betweenEvery as number;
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

/** Item 15: a fixed order for one caller ("start" with shuffle): the start song first, then the rest mixed by the call. */
export function startOrder<T extends { id: number }>(tracks: T[], startSong: number | undefined, shuffle: boolean, seed: string): T[] {
  const first = tracks.findIndex((t) => t.id === startSong);
  const rot = first > 0 ? [...tracks.slice(first), ...tracks.slice(0, first)] : [...tracks];
  if (!shuffle || rot.length < 3) return rot;
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rest = rot.slice(1);
  for (let i = rest.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const j = h % (i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [rot[0], ...rest];
}
