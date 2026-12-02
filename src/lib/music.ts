import { and, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { getSettings } from "@/lib/settings";
import { nextSongPos, parsePlaceRules, placeRule, songVolume, startOrder } from "@/lib/music-places";

/*
 * Music like a radio (Abraham, Nov 17, 2026, item 10). Each song is kept as short pieces. For each place (waiting for
 * staff, connecting to the payment line) the system remembers which piece is playing and when it started:
 *  - a caller who starts waiting hears the piece that is playing now (callers waiting together hear the same piece,
 *    at most one piece apart);
 *  - when a piece has finished, the next request moves on to the next piece (the next song after the last piece,
 *    and back to the first song after the last one);
 *  - when nobody is waiting, nothing moves on: the music pauses there, and the next caller picks it up from that point.
 * Free: the pieces are in R2 (the free storage already used for photos) and Twilio plays them as ordinary audio.
 */
export const MUSIC_PLACES = {
  staff: { label: "Waiting for staff to answer", setting: "musicStaffWait" },
  pay: { label: "Connecting to the payment line", setting: "musicPayConnect" },
} as const;
export type MusicPlace = keyof typeof MUSIC_PLACES;

/** New plan 9B item 16 (Abraham, Dec 2, 2026): every music place for the Music page: built-in ones (hooked into the
 *  phone) and added ones (not hooked until Claude connects them), with name and on/off. */
export type PlaceInfo = { id: string; name: string; builtIn: boolean; hooked: boolean; on: boolean; songs: string[] };
export function allPlaces(settings: Record<string, unknown>): PlaceInfo[] {
  const rules = parsePlaceRules(settings.musicPlaceRules);
  const builtIn = (Object.keys(MUSIC_PLACES) as MusicPlace[]).map((id) => ({
    id,
    name: rules[id]?.name ?? MUSIC_PLACES[id].label,
    builtIn: true,
    hooked: true,
    on: !rules[id]?.off,
    songs: String(settings[MUSIC_PLACES[id].setting] ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  }));
  const added = Object.entries(rules)
    .filter(([id, r]) => r.custom && !(id in MUSIC_PLACES))
    .map(([id, r]) => ({ id, name: r.name ?? id, builtIn: false, hooked: false, on: !r.off, songs: (r.songs ?? []).map(String) }));
  return [...builtIn, ...added];
}
export const PIECE_SECONDS = 8;

type Exec = { execute: typeof db.execute };

export const pieceKey = (trackId: number, piece: number) => `music/${trackId}/${piece}.wav`;
/** The Owner's original file, in 3 MB pieces (Abraham, Nov 18, 2026: Download and full-song playback). */
export const ORIGINAL_PIECE_BYTES = 3 * 1024 * 1024;
export const ORIGINAL_MAX_BYTES = 200 * 1024 * 1024;
export const originalKey = (trackId: number, n: number) => `music/${trackId}/original/${n}`;
/** New plan 9B item 14: a volume other than 100 percent is asked for with ?v= (the music route scales the piece). */
export const pieceUrl = (trackId: number, piece: number, volume = 100) => `${config.baseUrl()}/api/music/${pieceKey(trackId, piece)}${volume === 100 ? "" : `?v=${volume}`}`;

/** The songs chosen for a place, in order (only complete, not in Garbage). */
export async function placeTracks(place: MusicPlace): Promise<{ id: number; pieces: number; pieceSeconds: number }[]> {
  const s = (await getSettings()) as Record<string, unknown>;
  // New plan 9B item 16: a place turned off on the Music page has no music (as when no song is chosen, with no default song)
  if (placeRule(s, place).off) return [];
  const ids = String(s[MUSIC_PLACES[place].setting] ?? "")
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) {
    // Waiting for staff with no songs chosen (Abraham, Nov 27, 2026): the song "2 Phone Holding Music" when it is uploaded
    if (place !== "staff") return [];
    const [d] = await db
      .select({ id: schema.musicTracks.id, pieces: schema.musicTracks.pieces, pieceSeconds: schema.musicTracks.pieceSeconds, complete: schema.musicTracks.complete })
      .from(schema.musicTracks)
      .where(and(sql`lower(trim(${schema.musicTracks.name})) like '2 phone holding music%'`, isNull(schema.musicTracks.trashedAt)))
      .limit(1);
    return d && d.complete && d.pieces > 0 ? [d] : [];
  }
  const rows = await db
    .select({ id: schema.musicTracks.id, pieces: schema.musicTracks.pieces, pieceSeconds: schema.musicTracks.pieceSeconds, complete: schema.musicTracks.complete })
    .from(schema.musicTracks)
    .where(and(inArray(schema.musicTracks.id, ids), isNull(schema.musicTracks.trashedAt)));
  return ids.map((id) => rows.find((r) => r.id === id && r.complete && r.pieces > 0)).filter((r): r is NonNullable<typeof r> => Boolean(r));
}

/**
 * The piece to play now for this place (radio rules above), or null when the place has no music.
 * One database row per place, locked while it is read and moved on, so callers waiting together get the same piece.
 */
export async function nextPiece(place: MusicPlace, now = new Date()): Promise<{ trackId: number; piece: number; url: string } | null> {
  const tracks = await placeTracks(place);
  if (!tracks.length) return null;
  // New plan 9B item 13 (Abraham, Dec 2, 2026): shuffle per place (read before the transaction, never inside it)
  const rule = placeRule((await getSettings()) as Record<string, unknown>, place);
  const shuffle = Boolean(rule.shuffle);
  // Item 15: the radio starts (and starts over after a list change) at the start song; none set = the first song
  const startPos = Math.max(0, tracks.findIndex((t) => t.id === rule.startSong));
  return db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO music_radio (place, track_pos, piece, started_at) VALUES (${place}, ${startPos}, 0, ${now.toISOString()}::timestamptz) ON CONFLICT (place) DO NOTHING`); // a new place starts at the first piece, now
    const r = await (tx as unknown as Exec).execute(sql`SELECT track_pos, piece, started_at FROM music_radio WHERE place = ${place} FOR UPDATE`);
    const row = r.rows[0] as { track_pos: number; piece: number; started_at: string | Date };
    let pos = Number(row.track_pos);
    let piece = Number(row.piece);
    const started = new Date(row.started_at);
    // The list changed (a song removed): start that place from the top
    if (pos >= tracks.length || piece >= tracks[pos].pieces) {
      pos = startPos;
      piece = 0;
    } else if (now.getTime() >= started.getTime() + tracks[pos].pieceSeconds * 1000) {
      // This piece has finished: on to the next one (next song, then back to the first)
      piece += 1;
      if (piece >= tracks[pos].pieces) {
        piece = 0;
        pos = nextSongPos(pos, tracks.length, shuffle);
      }
    } else {
      // Still playing: join the same piece
      return { trackId: tracks[pos].id, piece, url: pieceUrl(tracks[pos].id, piece, songVolume(rule, tracks[pos].id)) };
    }
    await tx.execute(sql`UPDATE music_radio SET track_pos = ${pos}, piece = ${piece}, started_at = ${now.toISOString()}::timestamptz WHERE place = ${place}`);
    return { trackId: tracks[pos].id, piece, url: pieceUrl(tracks[pos].id, piece, songVolume(rule, tracks[pos].id)) };
  });
}

/**
 * New plan 9B item 15 (Abraham, Dec 2, 2026): "from the start" style: piece n of this caller's own wait (the start song
 * first; the list repeats). No shared radio row: each caller has their own place in the songs.
 */
export async function pieceFromStart(place: MusicPlace, n: number, seed: string): Promise<{ trackId: number; piece: number; url: string } | null> {
  const tracks = await placeTracks(place);
  if (!tracks.length) return null;
  const rule = placeRule((await getSettings()) as Record<string, unknown>, place);
  const list = startOrder(tracks, rule.startSong, Boolean(rule.shuffle), seed);
  const total = list.reduce((a, t) => a + t.pieces, 0);
  let k = ((n % total) + total) % total;
  for (const t of list) {
    if (k < t.pieces) return { trackId: t.id, piece: k, url: pieceUrl(t.id, k, songVolume(rule, t.id)) };
    k -= t.pieces;
  }
  return null;
}

/** One 8 kHz, 16-bit, mono WAV from the sound data of the pieces. */
export function joinWav(parts: Uint8Array[]): Buffer {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + len, 4);
  head.write("WAVE", 8);
  head.write("fmt ", 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(len, 40);
  return Buffer.concat([head, ...parts]);
}

