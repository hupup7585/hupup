"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { msgQuery } from "@/lib/url-message";
import { eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { R2_STOP_BYTES, r2Put, r2Used } from "@/lib/r2";
import { getSettings, saveSetting } from "@/lib/settings";
import { BETWEEN_EVERY_MAX, BETWEEN_EVERY_MIN, START_AFTER_MAX, STOP_AFTER_MAX, STOP_PLACES, VOLUME_MAX, VOLUME_MIN, okVolume, parsePlaceRules, CUSTOM_PLACES_MAX, PLACE_NAME_MAX, newPlaceId, type PlaceRule } from "@/lib/music-places";
import { PROMPTS } from "@/lib/ivr/prompts";
import { allPlaces, MUSIC_PLACES, ORIGINAL_MAX_BYTES, ORIGINAL_PIECE_BYTES, PIECE_SECONDS, originalKey, pieceKey, type MusicPlace } from "@/lib/music";

/* Music in Admin (Abraham, Nov 17, 2026): Owner only. The browser turns each song into phone-quality pieces. */

const MAX_PIECE_BYTES = 8000 * 2 * PIECE_SECONDS + 1024; // 8 kHz, 16-bit, mono WAV

/** Extra check HP2 (Nov 27, 2026): no new song once the free file storage (R2) is near its free limit. */
async function storageFull(adding = 0) {
  return (await r2Used()) + adding > R2_STOP_BYTES;
}

/** O26 (Main's audit sweep, Dec 4, 2026): who changed which song, and what. */
async function auditMusic(userId: number | null | undefined, action: string, id: number, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId: userId ?? null, action, entityType: "music_track", entityId: String(id), after });
}

export async function startTrackAction(name: string): Promise<{ id: number }> {
  const owner = await requireOwner("/admin/phone/music");
  if (await storageFull()) throw new Error("The free file storage is nearly full, so no new song can be uploaded. Remove old files or ask Hark.");
  const clean = name.replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 120) || "Song";
  const [t] = await db.insert(schema.musicTracks).values({ name: clean, pieceSeconds: PIECE_SECONDS }).returning({ id: schema.musicTracks.id });
  await auditMusic(owner.userId, "music.track_started", t.id, { name: clean });
  return t;
}

export async function savePieceAction(fd: FormData): Promise<{ ok: boolean }> {
  await requireOwner("/admin/phone/music");
  const id = Number(fd.get("id"));
  const n = Number(fd.get("n"));
  const file = fd.get("piece");
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(n) || n < 0 || n > 5000 || !(file instanceof File)) return { ok: false };
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Only our own WAV pieces: "RIFF....WAVE", and no bigger than one piece
  const head = new TextDecoder().decode(bytes.slice(0, 12));
  if (bytes.length > MAX_PIECE_BYTES || !head.startsWith("RIFF") || head.slice(8) !== "WAVE") return { ok: false };
  await r2Put(pieceKey(id, n), bytes, "audio/wav");
  return { ok: true };
}

/** One 3 MB piece of the Owner's original file (kept for Download and full playback). */
export async function saveOriginalPieceAction(fd: FormData): Promise<{ ok: boolean }> {
  await requireOwner("/admin/phone/music");
  const id = Number(fd.get("id"));
  const n = Number(fd.get("n"));
  const file = fd.get("piece");
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(n) || n < 0 || n > ORIGINAL_MAX_BYTES / ORIGINAL_PIECE_BYTES || !(file instanceof File)) return { ok: false };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length > ORIGINAL_PIECE_BYTES) return { ok: false };
  // Extra check HP2: an original of up to 200 MB is checked against the free limit as it arrives (every 10 pieces)
  if (n % 10 === 0 && (await storageFull(10 * ORIGINAL_PIECE_BYTES))) return { ok: false };
  await r2Put(originalKey(id, n), bytes, "application/octet-stream");
  return { ok: true };
}

/** The original file is all in: its name, type, size and number of pieces. */
export async function finishOriginalAction(id: number, info: { name: string; type: string; bytes: number; pieces: number }): Promise<{ ok: boolean }> {
  if (!isDbId(id)) return { ok: false }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await requireOwner("/admin/phone/music");
  if (!(info.bytes > 0 && info.bytes <= ORIGINAL_MAX_BYTES) || info.pieces !== Math.ceil(info.bytes / ORIGINAL_PIECE_BYTES)) return { ok: false };
  await db
    .update(schema.musicTracks)
    .set({ originalName: info.name.slice(0, 200), originalType: (info.type || "audio/mpeg").slice(0, 80), originalBytes: info.bytes, originalPieces: info.pieces })
    .where(eq(schema.musicTracks.id, id));
  await auditMusic(owner.userId, "music.original_saved", id, { originalName: info.name.slice(0, 200), bytes: info.bytes });
  revalidatePath("/admin/phone/music");
  return { ok: true };
}

export async function finishTrackAction(id: number, pieces: number, durationSec: number): Promise<{ ok: boolean }> {
  if (!isDbId(id)) return { ok: false }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const owner = await requireOwner("/admin/phone/music");
  await db.update(schema.musicTracks).set({ pieces, durationSec: Math.round(durationSec), complete: pieces > 0 }).where(eq(schema.musicTracks.id, id));
  await auditMusic(owner.userId, "music.track_finished", id, { pieces, durationSec: Math.round(durationSec) });
  revalidatePath("/admin/phone/music");
  return { ok: true };
}

export async function trashTrackAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  const id = Number(fd.get("id"));
  if (isDbId(id)) {
    await db.update(schema.musicTracks).set({ trashedAt: new Date() }).where(eq(schema.musicTracks.id, id)); // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
    await auditMusic(owner.userId, "music.track_trashed", id, { trashed: true });
  }
  revalidatePath("/admin/phone/music");
}

/** Which songs play where, in order. */
export async function savePlacesAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  // Item 14: every volume is checked before anything is saved
  for (const [k, raw] of fd.entries()) if (/-vol-\d+$/.test(k) && String(raw).trim() !== "" && !okVolume(Number(raw))) redirect(`/admin/phone/music?${msgQuery(`Volume: a whole number from ${VOLUME_MIN} to ${VOLUME_MAX} percent.`)}#places`);
  // Item 15: the numbers and recording slots are checked before anything is saved
  const bad = (m: string) => redirect(`/admin/phone/music?${msgQuery(m)}#places`);
  const num = (k: string, lo: number, hi: number, what: string) => {
    const raw = String(fd.get(k) ?? "").trim();
    if (raw === "") return 0;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < lo || n > hi) bad(`${what}: a whole number from ${lo} to ${hi}.`);
    return n;
  };
  const slotOf = (k: string, what: string) => {
    const v = String(fd.get(k) ?? "").trim();
    if (v === "" || v === "none") return undefined;
    if (!(v in PROMPTS)) bad(`${what}: "${v}" is not a recording slot (use a slot name from Hotline prompts, or none).`);
    return v;
  };
  const play: Record<string, PlaceRule> = {};
  // Item 16: every place on the page, the added ones too
  const placeIds = allPlaces((await getSettings()) as Record<string, unknown>).map((p) => p.id);
  for (const place of placeIds) {
    const r: PlaceRule = {};
    if (fd.get(`${place}-style`) === "start") r.style = "start";
    const start = Number(fd.get(`${place}-start`));
    if (Number.isInteger(start) && start > 0) r.startSong = start;
    const after = num(`${place}-after`, 0, START_AFTER_MAX, "Start the music after");
    if (after) r.startAfter = after;
    if ((STOP_PLACES as readonly string[]).includes(place)) {
      const stop = num(`${place}-stop`, 0, STOP_AFTER_MAX, "Stop after");
      if (stop) r.stopAfter = stop;
      const line = slotOf(`${place}-stopline`, "Line before the voicemail");
      if (line) r.stopLine = line;
    }
    const between = slotOf(`${place}-between`, "Between songs");
    const every = num(`${place}-every`, 0, BETWEEN_EVERY_MAX, "Between songs, every");
    if (between) {
      if (every < BETWEEN_EVERY_MIN) bad(`Between songs, every: a whole number from ${BETWEEN_EVERY_MIN} to ${BETWEEN_EVERY_MAX}.`);
      r.betweenLine = between;
      r.betweenEvery = every;
    }
    play[place] = r;
  }
  const rules = parsePlaceRules((await getSettings()).musicPlaceRules);
  for (const place of placeIds) {
    const ids = fd.getAll(place).map(String).filter((x) => /^\d+$/.test(x));
    // New plan 9B item 13 (Abraham, Dec 2, 2026): the order numbers (ties keep the order on the page), and shuffle
    const pos = (id: string) => {
      const n = Number(fd.get(`${place}-pos-${id}`));
      return Number.isFinite(n) ? n : 999;
    };
    const sorted = ids.map((id, i) => ({ id, i })).sort((a, b) => pos(a.id) - pos(b.id) || a.i - b.i).map((x) => x.id);
    const builtIn = place in MUSIC_PLACES;
    if (builtIn) await saveSetting(MUSIC_PLACES[place as MusicPlace].setting as "musicStaffWait", sorted.join(","), owner.userId);
    const shuffle = fd.get(`${place}-shuffle`) === "1";
    // New plan 9B item 14: each song's volume at this place (100 = as uploaded, not saved); a wrong number stops the save
    const volumes: Record<string, number> = {};
    for (const [k, raw] of fd.entries()) {
      const m = k.match(new RegExp(`^${place}-vol-(\\d+)$`));
      if (!m || String(raw).trim() === "") continue;
      const n = Number(raw);
      if (n !== 100) volumes[m[1]] = n;
    }
    const { style, startSong, startAfter, stopAfter, stopLine, betweenLine, betweenEvery } = play[place];
    rules[place] = { ...rules[place], shuffle: shuffle || undefined, volumes: Object.keys(volumes).length ? volumes : undefined, style, startSong, startAfter, stopAfter, stopLine, betweenLine, betweenEvery, ...(builtIn ? {} : { songs: sorted.map(Number) }) };
    if (!Object.values(rules[place]).some((v) => v !== undefined)) delete rules[place];
  }
  await saveSetting("musicPlaceRules", Object.keys(rules).length ? JSON.stringify(rules) : "", owner.userId);
  revalidatePath("/admin/phone/music");
  // Phone audit 23 (Nov 24, 2026): the Owner sees that it saved
  redirect(`/admin/phone/music?${msgQuery("Saved.")}#places`);
}

/**
 * New plan 9B item 12 (Abraham, Dec 2, 2026): what callers hear while staff are rung. Ringing (the switch off), music
 * (on, 0 seconds), or ringing for N seconds and then music. Saved in the same two settings All settings shows, with
 * history and Undo there.
 */
export async function saveStaffWaitAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  const mode = String(fd.get("mode") ?? "");
  const secs = Number(fd.get("seconds"));
  if (!["ringing", "music", "ring-then-music"].includes(mode)) redirect(`/admin/phone/music?${msgQuery("Choose ringing, music, or ringing then music.")}#staff-wait`);
  if (mode === "ring-then-music" && !(Number.isInteger(secs) && secs >= 6 && secs <= 300)) redirect(`/admin/phone/music?${msgQuery("Seconds of ringing: a whole number from 6 to 300.")}#staff-wait`);
  await saveSetting("staffHoldMusicOn", mode !== "ringing", owner.userId);
  if (mode !== "ringing") await saveSetting("timerStaffRingBeforeMusic", String(mode === "music" ? 0 : secs), owner.userId);
  revalidatePath("/admin/phone/music");
  redirect(`/admin/phone/music?${msgQuery("Saved.")}#staff-wait`);
}

/* New plan 9B item 16 (Abraham, Dec 2, 2026): the places themselves. Owner only; each save is one musicPlaceRules
   change with history and Undo in All settings. Built-in places can be renamed and turned off, never removed (the phone
   uses them). Added places show "Needs Claude to connect" until code plays them. */
const back = (m: string) => redirect(`/admin/phone/music?${msgQuery(m)}#music-places`);
const saveRules = async (rules: Record<string, PlaceRule>, userId: number | null | undefined) =>
  saveSetting("musicPlaceRules", Object.keys(rules).length ? JSON.stringify(rules) : "", userId);

export async function savePlaceListAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  const st = (await getSettings()) as Record<string, unknown>;
  const rules = parsePlaceRules(st.musicPlaceRules);
  for (const p of allPlaces(st)) {
    const name = String(fd.get(`name-${p.id}`) ?? "").trim();
    if (!name) back("Each place needs a name.");
    if (name.length > PLACE_NAME_MAX) back(`A place name can be at most ${PLACE_NAME_MAX} letters.`);
    const builtInName = p.builtIn ? MUSIC_PLACES[p.id as MusicPlace].label : null;
    const on = fd.get(`on-${p.id}`) === "1";
    rules[p.id] = { ...rules[p.id], name: name === builtInName ? undefined : name, off: on ? undefined : true };
    if (!Object.values(rules[p.id]).some((v) => v !== undefined)) delete rules[p.id];
  }
  await saveRules(rules, owner.userId);
  revalidatePath("/admin/phone/music");
  back("Saved.");
}

export async function addPlaceAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  const name = String(fd.get("name") ?? "").trim();
  if (!name || name.length > PLACE_NAME_MAX) back(`Give the new place a name of 1 to ${PLACE_NAME_MAX} letters.`);
  const rules = parsePlaceRules((await getSettings()).musicPlaceRules);
  if (Object.values(rules).filter((r) => r.custom).length >= CUSTOM_PLACES_MAX) back(`At most ${CUSTOM_PLACES_MAX} added places.`);
  let id = newPlaceId();
  while (rules[id] || id in MUSIC_PLACES) id = `${id}x`;
  rules[id] = { custom: true, name };
  await saveRules(rules, owner.userId);
  revalidatePath("/admin/phone/music");
  back(`Added "${name}". It needs Claude to connect it to the phone before callers hear it.`);
}

export async function removePlaceAction(fd: FormData) {
  const owner = await requireOwner("/admin/phone/music");
  const id = String(fd.get("id") ?? "");
  const rules = parsePlaceRules((await getSettings()).musicPlaceRules);
  if (id in MUSIC_PLACES) back("Built-in places are used by the phone and cannot be removed. Turn them off instead.");
  if (!rules[id]?.custom) back("That place is not on the list.");
  delete rules[id];
  await saveRules(rules, owner.userId);
  revalidatePath("/admin/phone/music");
  back("Removed. Undo Last Change at the top of this page brings it back.");
}

/** Rule R6 (Abraham, Dec 2, 2026): undo the last save on the Music page (songs per place, place rules, staff wait). */
const MUSIC_PAGE_SETTINGS = ["musicStaffWait", "musicPayConnect", "musicPlaceRules", "staffHoldMusicOn", "timerStaffRingBeforeMusic"] as const;
export async function undoMusicAction() {
  const owner = await requireOwner("/admin/phone/music");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(MUSIC_PAGE_SETTINGS as never, owner.userId, "Music page");
  revalidatePath("/admin/phone/music");
  redirect(`/admin/phone/music?${msgQuery(r.restored.length ? `Undone: ${r.restored.join(", ")}.${r.skipped.length ? ` Left alone (changed since): ${r.skipped.join(", ")}.` : ""}` : r.skipped.length ? `Nothing undone: ${r.skipped.join(", ")} changed since.` : "Nothing to undo yet.")}`);
}
