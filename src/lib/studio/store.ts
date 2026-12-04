import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { NOT_PUCK_WARNING, STUDIO_CHUNK_BYTES, STUDIO_MAX_BYTES, isPuck } from "@/lib/studio/store-shared";

export { NOT_PUCK_WARNING, STUDIO_CHUNK_BYTES, STUDIO_MAX_BYTES, isPuck };

/**
 * Recording Studio storage (Abraham, Dec 4, 2026; switch recordingStudio, Off).
 *  - Files are saved in pieces in the database (like line recordings; no paid storage). A saved file never changes: an
 *    edit, a restore or a copy is a new file whose parent is the one it came from (the version history).
 *  - Save to Slot makes an ordinary upload on the line (source "upload"): it waits, Uploaded, until the Owner presses
 *    Use This One. Unlike a normal upload it never goes on the line by itself, even for a line whose words changed.
 *  - Delete asks twice, only hides the file, and is refused while a live line plays it.
 */
export const STUDIO_SOURCES = ["upload", "studio", "slot", "tts", "mic", "music"] as const;
export type StudioSource = (typeof STUDIO_SOURCES)[number];
export type StudioFile = typeof schema.studioFiles.$inferSelect;

export const studioOn = (st: Record<string, unknown> | null | undefined) => st?.recordingStudio === true;
export const STUDIO_OFF = "The Recording Studio is off (Settings, Recording Studio).";


/** WAV, MP3 or M4A, from the first bytes. Only WAV and MP3 can go into a slot (the phone line plays those). */
export function studioAudioKind(head: Uint8Array): "audio/wav" | "audio/mpeg" | "audio/mp4" | null {
  const s = (a: number, b: number) => String.fromCharCode(...head.subarray(a, b));
  if (head.length >= 12 && s(0, 4) === "RIFF" && s(8, 12) === "WAVE") return "audio/wav";
  if (head.length >= 12 && s(4, 8) === "ftyp") return "audio/mp4";
  if (head.length >= 3 && s(0, 3) === "ID3") return "audio/mpeg";
  if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return "audio/mpeg";
  return null;
}
const EXT: Record<string, string> = { "audio/wav": "wav", "audio/mpeg": "mp3", "audio/mp4": "m4a" };
export const studioExt = (contentType: string) => EXT[contentType] ?? "bin";

/** The file name kept to plain letters, numbers, spaces, dashes and dots. */
export const cleanName = (n: unknown) => String(n ?? "").replace(/[^\w .()-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Recording";

export type NewStudioFile = {
  name: string;
  source: StudioSource;
  sizeBytes: number;
  parentId?: number | null;
  slotKey?: string | null;
  recordingId?: number | null;
  seconds?: number | null;
  voice?: string | null;
  speedPercent?: number | null;
  text?: string | null;
  note?: string | null;
};

/** Starts a new file (Save as New File, an upload, a restore). The pieces follow with saveStudioChunk. */
export async function startStudioFile(f: NewStudioFile, userId: number | null) {
  if (!STUDIO_SOURCES.includes(f.source)) throw new Error("Unknown kind of file.");
  if (!Number.isInteger(f.sizeBytes) || f.sizeBytes <= 0 || f.sizeBytes > STUDIO_MAX_BYTES) throw new Error("Keep the recording under 10 MB.");
  if (f.parentId != null && !(await getStudioFile(f.parentId))) throw new Error("The file this was made from is not there.");
  await (await import("@/lib/db-room")).assertDatabaseRoom(f.sizeBytes);
  const text = f.text?.trim() ? f.text.trim().slice(0, 4000) : null;
  const [r] = await db
    .insert(schema.studioFiles)
    .values({
      name: cleanName(f.name),
      source: f.source,
      parentId: f.parentId ?? null,
      slotKey: f.slotKey?.slice(0, 200) || null,
      recordingId: f.recordingId ?? null,
      contentType: "application/octet-stream",
      sizeBytes: f.sizeBytes,
      seconds: f.seconds != null && Number.isFinite(f.seconds) ? Math.round(f.seconds * 100) / 100 : null,
      voice: f.voice?.slice(0, 100) || null,
      speedPercent: f.speedPercent != null && Number.isFinite(f.speedPercent) ? Math.round(f.speedPercent) : null,
      text,
      // Make from Text: the words and the clip stay a draft until Abraham confirms them
      textStatus: text ? "draft" : null,
      note: f.note?.slice(0, 1000) || null,
      createdBy: userId,
    })
    .returning();
  return r;
}

/** One piece of a file; the last piece checks the whole file is there and is sound. */
export async function saveStudioChunk(id: number, idx: number, data: Uint8Array, last: boolean, userId: number | null) {
  if (!data.length || data.length > STUDIO_CHUNK_BYTES || !Number.isInteger(idx) || idx < 0) throw new Error("That piece of the file didn't arrive.");
  const f = await getStudioFile(id);
  if (!f || f.complete) throw new Error("That file isn't open for saving.");
  await db.insert(schema.studioFileChunks).values({ fileId: id, idx, data: Buffer.from(data) }).onConflictDoNothing();
  if (!last) return { complete: false };
  const bytes = await studioFileBytes(id, true);
  if (!bytes || bytes.length !== f.sizeBytes) return { complete: false };
  const kind = studioAudioKind(bytes.subarray(0, 16));
  if (!kind) throw new Error("That file isn't a WAV, MP3 or M4A recording.");
  await db.update(schema.studioFiles).set({ complete: true, contentType: kind }).where(eq(schema.studioFiles.id, id));
  await db.insert(schema.auditLog).values({ userId, action: "studio.file_saved", entityType: "studio_file", entityId: String(id), after: { name: f.name, source: f.source, parentId: f.parentId, note: f.note } });
  return { complete: true };
}

/** A whole file in one call (tests and small server-side saves). */
export async function saveStudioFile(f: Omit<NewStudioFile, "sizeBytes">, bytes: Uint8Array, userId: number | null) {
  const r = await startStudioFile({ ...f, sizeBytes: bytes.length }, userId);
  let res = { complete: false };
  for (let i = 0, idx = 0; i < bytes.length; i += STUDIO_CHUNK_BYTES, idx++) {
    res = await saveStudioChunk(r.id, idx, bytes.subarray(i, i + STUDIO_CHUNK_BYTES), i + STUDIO_CHUNK_BYTES >= bytes.length, userId);
  }
  if (!res.complete) throw new Error("The file didn't save.");
  return (await getStudioFile(r.id))!;
}

export async function getStudioFile(id: number) {
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return null;
  const [r] = await db.select().from(schema.studioFiles).where(eq(schema.studioFiles.id, id)).limit(1);
  return r ?? null;
}

export async function studioFileBytes(id: number, evenIfOpen = false): Promise<Buffer | null> {
  const f = await getStudioFile(id);
  if (!f || (!f.complete && !evenIfOpen)) return null;
  const chunks = await db.select().from(schema.studioFileChunks).where(eq(schema.studioFileChunks.fileId, id)).orderBy(asc(schema.studioFileChunks.idx));
  return chunks.length ? Buffer.concat(chunks.map((c) => c.data)) : null;
}

/** Every saved file that is not deleted, newest first, with the slots it was saved into. */
export async function listStudioFiles() {
  const files = await db.select().from(schema.studioFiles).where(and(eq(schema.studioFiles.complete, true), isNull(schema.studioFiles.deletedAt))).orderBy(desc(schema.studioFiles.createdAt));
  const saves = files.length ? await db.select().from(schema.studioSlotSaves).where(inArray(schema.studioSlotSaves.fileId, files.map((f) => f.id))) : [];
  const live = await liveRecordingIds();
  return files.map((f) => {
    const s = saves.filter((x) => x.fileId === f.id);
    return { ...f, slots: [...new Set(s.map((x) => x.slotKey))], liveSlots: [...new Set(s.filter((x) => live.has(x.recordingId)).map((x) => x.slotKey))] };
  });
}

/** The "Not in a Slot Yet" folder: saved files never put into any slot. */
export async function filesNotInSlot() {
  return (await listStudioFiles()).filter((f) => f.slots.length === 0);
}

async function liveRecordingIds(): Promise<Set<number>> {
  const rows = await db.select({ rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts);
  return new Set(rows.map((r) => r.rec).filter((x): x is number => x != null));
}

/** Every version of a file: the first one it came from and everything made from it, oldest first (who, when, what). */
export async function versionHistory(id: number): Promise<StudioFile[]> {
  let f = await getStudioFile(id);
  if (!f) return [];
  const seen = new Set<number>();
  while (f.parentId != null && !seen.has(f.id)) {
    seen.add(f.id);
    const p = await getStudioFile(f.parentId);
    if (!p) break;
    f = p;
  }
  const out: StudioFile[] = [f];
  let level = [f.id];
  while (level.length && out.length < 500) {
    const kids = await db.select().from(schema.studioFiles).where(inArray(schema.studioFiles.parentId, level));
    const fresh = kids.filter((k) => !out.some((o) => o.id === k.id));
    out.push(...fresh);
    level = fresh.map((k) => k.id);
  }
  return out.filter((v) => v.complete).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
}

/** Restore an older version: a NEW file with the old sound (nothing is overwritten); its parent is the old version. */
export async function restoreVersion(id: number, userId: number | null) {
  const old = await getStudioFile(id);
  const bytes = old ? await studioFileBytes(id) : null;
  if (!old || !bytes) throw new Error("That version is not there.");
  const when = old.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const r = await saveStudioFile(
    { name: old.name, source: "studio", parentId: old.id, slotKey: old.slotKey, seconds: old.seconds, voice: old.voice, speedPercent: old.speedPercent, text: old.text, note: `Restored the version of ${when}` },
    bytes,
    userId,
  );
  await db.insert(schema.auditLog).values({ userId, action: "studio.version_restored", entityType: "studio_file", entityId: String(r.id), after: { from: old.id } });
  return r;
}

/**
 * Save to Slot: the file becomes an upload on the line, waiting (Uploaded) until Use This One. The line's exact words
 * must be confirmed (as for any upload). A clip in a voice other than Puck needs `notPuckOk` (the Owner saw "Hotline
 * lines are Puck"); a Make from Text clip whose words are still a draft goes in only if they are the line's confirmed words.
 */
export async function saveToSlot(fileId: number, slotKey: string, userId: number | null, opts: { notPuckOk?: boolean } = {}) {
  const f = await getStudioFile(fileId);
  const bytes = f && !f.deletedAt ? await studioFileBytes(fileId) : null;
  if (!f || !bytes) throw new Error("That file is not there.");
  if (f.contentType !== "audio/wav" && f.contentType !== "audio/mpeg") throw new Error("Only a WAV or MP3 file can go into a slot. Open it in the studio and save it as a new file first.");
  if (bytes.length > STUDIO_MAX_BYTES) throw new Error("Keep the recording under 10 MB.");
  const { findSlot, isConfirmed } = await import("@/lib/slot-status");
  const slot = await findSlot(slotKey);
  if (!slot) throw new Error("That recording slot doesn't exist.");
  if (!(await isConfirmed(slotKey))) throw new Error("Abraham has not confirmed this exact text yet. Record and upload it only after he confirms it.");
  if (!isPuck(f.voice) && !opts.notPuckOk) throw new Error(`${NOT_PUCK_WARNING}. This clip is in another voice: confirm to save it anyway.`);
  if (f.text && f.textStatus !== "approved" && f.text.trim() !== slot.text.trim()) throw new Error("This clip's words are still a draft and are not the line's confirmed words.");
  await (await import("@/lib/db-room")).assertDatabaseRoom(bytes.length);
  const [rec] = await db
    .insert(schema.promptRecordings)
    .values({ promptKey: slotKey, source: "upload", fileName: `${cleanName(f.name)}.${studioExt(f.contentType)}`.slice(0, 200), contentType: f.contentType, sizeBytes: bytes.length, wording: slot.text, createdBy: userId })
    .returning();
  const CH = 3 * 1024 * 1024;
  for (let i = 0, idx = 0; i < bytes.length; i += CH, idx++) await db.insert(schema.promptRecordingChunks).values({ recordingId: rec.id, idx, data: bytes.subarray(i, i + CH) });
  await db.update(schema.promptRecordings).set({ complete: true }).where(eq(schema.promptRecordings.id, rec.id));
  await db.insert(schema.studioSlotSaves).values({ fileId, recordingId: rec.id, slotKey, createdBy: userId });
  await db.insert(schema.auditLog).values({ userId, action: "studio.saved_to_slot", entityType: "recording_slot", entityId: slotKey, after: { fileId, recordingId: rec.id, note: "Uploaded, waiting for Use This One" } });
  return { recordingId: rec.id };
}

/** Use This One from the studio: the same step as on the line's page (the only way anything reaches callers). */
export async function useThisOne(slotKey: string, recordingId: number, userId: number | null) {
  const { chooseRecording } = await import("@/lib/prompt-recordings");
  await chooseRecording(slotKey, recordingId, userId);
  await db.insert(schema.auditLog).values({ userId, action: "voice_prompt.recording_used", entityType: "voice_prompt", entityId: slotKey, after: { recordingId, from: "studio" } });
  // as on the line's page: a recording made after the words changed clears the line's alert (an older one keeps it)
  const { getRecording } = await import("@/lib/prompt-recordings");
  const chosen = await getRecording(recordingId);
  await (await import("@/lib/recording-flags")).clearRecordingFlag(slotKey, userId, chosen?.createdAt ?? null);
}

/** The slots a live line plays this file on (deleting is refused while there is one). */
export async function liveSlotsFor(fileId: number): Promise<string[]> {
  const saves = await db.select().from(schema.studioSlotSaves).where(eq(schema.studioSlotSaves.fileId, fileId));
  const f = await getStudioFile(fileId);
  const recs = [...saves.map((s) => s.recordingId), ...(f?.recordingId ? [f.recordingId] : [])];
  if (!recs.length) return [];
  const live = await db.select().from(schema.voicePrompts).where(inArray(schema.voicePrompts.recordingId, recs));
  return [...new Set(live.map((l) => l.key))];
}

export const DELETE_FIRST = "Delete this file? It is hidden from the studio; the slots' own recordings are not touched.";
export const DELETE_SECOND = "Are you sure? Press Delete again to delete it.";

/**
 * Delete asks twice: `confirmations` is how many times the Owner said yes (the page asks DELETE_FIRST, then
 * DELETE_SECOND). The file is only hidden (kept in the database), and a file a live line plays is never deleted.
 */
export async function deleteStudioFile(id: number, userId: number | null, confirmations: number) {
  const f = await getStudioFile(id);
  if (!f || f.deletedAt) throw new Error("That file is not there.");
  const live = await liveSlotsFor(id);
  if (live.length) throw new Error(`This file is live on the phone line (${live.join(", ")}), so it can't be deleted.`);
  if (confirmations < 1) return { ask: DELETE_FIRST };
  if (confirmations < 2) return { ask: DELETE_SECOND };
  await db.update(schema.studioFiles).set({ deletedAt: new Date(), deletedBy: userId }).where(eq(schema.studioFiles.id, id));
  await db.insert(schema.auditLog).values({ userId, action: "studio.file_deleted", entityType: "studio_file", entityId: String(id), after: { name: f.name, kept: "hidden only; the data is kept" } });
  return { deleted: true };
}

/** Abraham confirms a Make from Text clip's words (Owner only; checked by the caller). */
export async function approveClipText(id: number, userId: number | null) {
  const f = await getStudioFile(id);
  if (!f?.text) throw new Error("That clip has no words to confirm.");
  await db.update(schema.studioFiles).set({ textStatus: "approved" }).where(eq(schema.studioFiles.id, id));
  await db.insert(schema.auditLog).values({ userId, action: "studio.text_approved", entityType: "studio_file", entityId: String(id), after: { text: f.text } });
}

/** A studio project: the timeline (clips by file id, their order and gaps), markers and settings, to reopen later. */
export type StudioProjectData = {
  tracks: { name: string; clips: { fileId: number; start: number; from?: number; to?: number; gain?: number }[] }[];
  gaps?: number[];
  markers?: { at: number; name: string }[];
  speed?: number;
};
export const PROJECT_MAX_BYTES = 200_000;

export function cleanProjectData(raw: unknown): StudioProjectData {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const tracks = (Array.isArray(r.tracks) ? r.tracks : []).slice(0, 8).map((t) => {
    const tt = (t ?? {}) as Record<string, unknown>;
    return {
      name: cleanName(tt.name).slice(0, 40),
      clips: (Array.isArray(tt.clips) ? tt.clips : []).slice(0, 500).flatMap((c) => {
        const cc = (c ?? {}) as Record<string, unknown>;
        const fileId = Number(cc.fileId);
        if (!Number.isInteger(fileId) || fileId <= 0) return [];
        return [{ fileId, start: num(cc.start, 0, 3600, 0), ...(cc.from != null ? { from: num(cc.from, 0, 3600, 0) } : {}), ...(cc.to != null ? { to: num(cc.to, 0, 3600, 0) } : {}), ...(cc.gain != null ? { gain: num(cc.gain, -60, 24, 0) } : {}) }];
      }),
    };
  });
  const out: StudioProjectData = { tracks };
  if (Array.isArray(r.gaps)) out.gaps = r.gaps.slice(0, 500).map((g) => Math.round(num(g, 0, 3, 0) * 10) / 10);
  if (Array.isArray(r.markers)) out.markers = r.markers.slice(0, 200).map((m) => ({ at: num((m as { at?: unknown })?.at, 0, 3600, 0), name: cleanName((m as { name?: unknown })?.name).slice(0, 60) }));
  if (r.speed != null) out.speed = Math.round(num(r.speed, 50, 200, 100));
  if (JSON.stringify(out).length > PROJECT_MAX_BYTES) throw new Error("The project is too big to save.");
  return out;
}

export async function saveProject(name: string, data: unknown, userId: number | null, id?: number | null) {
  const clean = cleanProjectData(data);
  if (id) {
    const [r] = await db.update(schema.studioProjects).set({ name: cleanName(name), data: clean, updatedBy: userId, updatedAt: new Date() }).where(eq(schema.studioProjects.id, id)).returning();
    if (!r) throw new Error("That project is not there.");
    return r;
  }
  const [r] = await db.insert(schema.studioProjects).values({ name: cleanName(name), data: clean, createdBy: userId, updatedBy: userId }).returning();
  return r;
}

export async function getProject(id: number) {
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return null;
  const [r] = await db.select().from(schema.studioProjects).where(eq(schema.studioProjects.id, id)).limit(1);
  return r ?? null;
}

export async function listProjects() {
  return db.select({ id: schema.studioProjects.id, name: schema.studioProjects.name, updatedAt: schema.studioProjects.updatedAt }).from(schema.studioProjects).orderBy(desc(schema.studioProjects.updatedAt));
}
