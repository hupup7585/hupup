import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { recordingBytes, storeGoogleRecording, synthesize } from "@/lib/prompt-recordings";

/**
 * A household name in the hotline voice (Puck) at the Owner's name speed (Abraham, Nov 25, 2026, 12:36). Made by Google
 * once, then kept, so the same name at the same speed is never made twice.
 */
export const NAME_VOICE = "en-US-Chirp3-HD-Puck";

/**
 * Deep check Dec 2 item 23: the Google voice for names and live lines, from Admin "nameVoice" (default Puck, today), so
 * a switch to Achird never mixes two voices in one sentence. Only a Google Chirp 3 HD voice name is taken.
 */
export async function nameVoiceSetting(): Promise<string> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = String((await getSettings()).nameVoice ?? "").trim();
    // P24 (Abraham, Dec 3, 2026, 9:50 PM ET): Puck forever; a saved Achird is never used
    return /^en-US-Chirp3-HD-[A-Z][a-z]+$/.test(v) && v !== "en-US-Chirp3-HD-Achird" ? v : NAME_VOICE;
  } catch {
    return NAME_VOICE;
  }
}

/** Hotline A item 7: the longest a call step waits for Google to make a name (then the computer voice says it). */
export const NAME_VOICE_DEADLINE_MS = 3_000;

/** The kept copy's name: the voice is part of it, so audio made in another voice is never reused. */
export const keyFor = (text: string, rate: number, voice = NAME_VOICE) => `name:${createHash("sha256").update(`${voice}|${rate.toFixed(2)}|${text}`).digest("hex").slice(0, 40)}`;

/** The name's audio: the kept copy, else made by Google now and kept. Null when Google could not make it. */
export async function nameVoiceAudio(text: string, rate: number, fetcher: typeof fetch = fetch): Promise<Buffer | Uint8Array | null> {
  const voice = await nameVoiceSetting();
  const key = keyFor(text, rate, voice);
  const [have] = await db
    .select({ id: schema.promptRecordings.id })
    .from(schema.promptRecordings)
    .where(and(eq(schema.promptRecordings.promptKey, key), eq(schema.promptRecordings.complete, true)))
    .orderBy(desc(schema.promptRecordings.id))
    .limit(1);
  const kept = have ? await recordingBytes(have.id) : null;
  if (kept) return kept;
  try {
    const audio = await synthesize(text, voice, fetcher, rate);
    await storeGoogleRecording(key, `${key.slice(5, 17)}.mp3`, text, audio, null);
    return audio;
  } catch {
    return null;
  }
}

/**
 * Hotline A item 7 (Dec 1, 2026): is the name's Google audio ready? Made inside the call step (within the deadline),
 * so the step can play it, or else have the computer voice say the name. Before, the audio was made only when Twilio
 * fetched the link; a Google failure then was silence where the name should be.
 */
export async function nameVoiceReady(text: string, rate: number, fetcher: typeof fetch = fetch, deadlineMs = NAME_VOICE_DEADLINE_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
  });
  const audio = await Promise.race([nameVoiceAudio(text, rate, fetcher).catch(() => null), late]).finally(() => clearTimeout(timer));
  return Boolean(audio);
}
