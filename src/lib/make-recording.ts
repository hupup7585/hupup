import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { RECORDING_CHUNK_BYTES, googleTtsReady, googleVoiceName, synthesize } from "@/lib/prompt-recordings";

/**
 * M3 alternative (Owner options, Dec 3, 2026). The decision stays: Hark makes the recordings outside the app and
 * uploads them. The Owner switch "makeRecordingOn" (off by default) shows a Make Recording button on each confirmed slot
 * of the Recording text list: Google Text-to-Speech reads the slot's exact confirmed text in the hotline voice, and the
 * file is saved on the slot WAITING (the newest recording, with its player), exactly like one of Hark's uploads. Nothing
 * plays on the phone until the Owner listens to it and presses Use This One (the preview).
 *
 * It costs money (Google Text-to-Speech), so the switch turns on only with the Google key in Vercel and, while the
 * safety check is on (locked on), a fresh code and the typed words (src/lib/switch-guard.ts, like googleLiveVoice).
 * With the switch off the button does not show and the action refuses.
 */
export const MAKE_RECORDING_OFF = "Make Recording is off. It uses the paid Google voice, so it is switched on only on this page with the safety check. Nothing was made.";
export const MAKE_RECORDING_NO_KEY = "GOOGLE_TTS_API_KEY is not in Vercel, so Make Recording can't be used. Nothing was made.";

/** Why a recording cannot be made now, or null when it can. */
export function makeRecordingRefusal(switchOn: boolean, env: Record<string, string | undefined> = process.env): string | null {
  if (!switchOn) return MAKE_RECORDING_OFF;
  if (!googleTtsReady(env)) return MAKE_RECORDING_NO_KEY;
  return null;
}

/** Make one slot's recording with the Google voice. Saved waiting on the slot; never put on the line here. */
export async function makeSlotRecording(key: string, userId: number | null, fetcher: typeof fetch = fetch): Promise<{ ok: true; id: number } | { ok: false; message: string }> {
  const { getSettings } = await import("@/lib/settings");
  const refusal = makeRecordingRefusal((await getSettings()).makeRecordingOn === true);
  if (refusal) return { ok: false, message: refusal };
  const { findSlot, isConfirmed } = await import("@/lib/slot-status");
  const slot = await findSlot(key);
  if (!slot) return { ok: false, message: "That slot was not found. Nothing was made." };
  if (!(await isConfirmed(key))) return { ok: false, message: "Abraham has not confirmed this exact text yet. Make a recording only after he confirms it." };
  const text = slot.text.trim();
  if (!text) return { ok: false, message: "This slot has no words to read. Nothing was made." };
  let data: Buffer;
  try {
    data = await synthesize(text, googleVoiceName(), fetcher);
  } catch (e) {
    return { ok: false, message: `${(e as Error).message} Nothing was made.` };
  }
  await (await import("@/lib/db-room")).assertDatabaseRoom(data.length);
  const safe = key.replace(/[^A-Za-z0-9_-]+/g, "-");
  const [r] = await db
    .insert(schema.promptRecordings)
    // saved like an upload (so it waits for Use This One), named so the list shows it was made with the Google voice
    .values({ promptKey: key, source: "upload", fileName: `${safe}-made-with-google-voice.mp3`, contentType: "audio/mpeg", sizeBytes: data.length, createdBy: userId, wording: text })
    .returning();
  for (let i = 0; i * RECORDING_CHUNK_BYTES < data.length; i++) {
    await db.insert(schema.promptRecordingChunks).values({ recordingId: r.id, idx: i, data: data.subarray(i * RECORDING_CHUNK_BYTES, (i + 1) * RECORDING_CHUNK_BYTES) });
  }
  await db.update(schema.promptRecordings).set({ complete: true }).where(eq(schema.promptRecordings.id, r.id));
  await db.insert(schema.auditLog).values({ userId, action: "recording_slot.made_google", entityType: "recording_slot", entityId: key, after: { recordingId: r.id, sizeBytes: data.length, voice: googleVoiceName() } });
  return { ok: true, id: r.id };
}
