import { codeSwitch } from "@/lib/code-switches";
import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { db, schema } from "@/lib/db";
import { googleRecordingFor, googleTtsReady, googleVoiceName, storeGoogleRecording, synthesize } from "@/lib/prompt-recordings";
import { promptRecordingLink } from "@/lib/signed-link";

/**
 * Spoken answers: record what the caller says, type it up with Google Speech-to-Text, read it back (Abraham, Nov 13,
 * 2026). PREVIEW ONLY: on the live line callers keep today's spoken answers until Abraham approves the price per call
 * (STT_LIVE_APPROVED). Uses the V1 API, standard model (Abraham, Nov 17, 2026: turned on, data logging OFF, about $0.024 a minute after the first 60 minutes a
 * month free; data logging stays off in the Google Cloud console). Needs a Google key with the Cloud Speech-to-Text API allowed: GOOGLE_STT_API_KEY, or the same
 * GOOGLE_TTS_API_KEY if both APIs are ticked on it.
 */
export const STT_LIVE_APPROVED = true; // Abraham, Nov 17, 2026: "Turn on" (data logging off)

export function sttKey(env: Record<string, string | undefined> = process.env) {
  return env.GOOGLE_STT_API_KEY || env.GOOGLE_TTS_API_KEY || null;
}

export function sttActive(env: Record<string, string | undefined> = process.env) {
  // Typing up needs a Speech-to-Text key; the read-back is made with GOOGLE_TTS_API_KEY (never Twilio's Say)
  if (!sttKey(env) || !env.GOOGLE_TTS_API_KEY) return false;
  return codeSwitch("speech_to_text", STT_LIVE_APPROVED) || env.VERCEL_ENV !== "production";
}

/** Google Speech-to-Text (phone call model): the words, or "" when nothing was understood. */
export async function recognize(audio: Buffer, hints: string[], fetcher: typeof fetch = fetch): Promise<string> {
  const key = sttKey();
  if (!key) throw new Error("Speech to text isn't set up.");
  const res = await fetcher(`https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      config: { languageCode: "en-US", model: "phone_call", useEnhanced: false, speechContexts: hints.length ? [{ phrases: hints.slice(0, 500) }] : undefined },
      audio: { content: audio.toString("base64") },
    }),
  });
  if (!res.ok) throw new Error(`Speech to text answered ${res.status}`);
  const j = (await res.json()) as { results?: { alternatives?: { transcript?: string }[] }[] };
  return (j.results ?? []).map((r) => r.alternatives?.[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Deep check Nov 30 (X3): Google's synchronous recognize takes at most 1 minute of audio (longer is refused), while a
 * delivery note may run to the Admin limit (3 minutes to start). A WAV is cut into whole pieces of at most `maxSec`
 * seconds, each a complete WAV of its own (same format); anything that is not a plain WAV is returned as it is.
 */
export function wavPieces(wav: Buffer, maxSec = 55): Buffer[] {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") return [wav];
  let fmt: Buffer | null = null;
  let data: Buffer | null = null;
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = wav.toString("ascii", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const body = wav.subarray(at + 8, Math.min(wav.length, at + 8 + size));
    if (id === "fmt ") fmt = body;
    if (id === "data") data = body;
    at += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.length < 16) return [wav];
  const byteRate = fmt.readUInt32LE(8);
  const blockAlign = fmt.readUInt16LE(12) || 1;
  const step = Math.max(blockAlign, Math.floor((byteRate * maxSec) / blockAlign) * blockAlign);
  if (!byteRate || data.length <= step) return [wav];
  const out: Buffer[] = [];
  for (let i = 0; i < data.length; i += step) {
    const part = data.subarray(i, Math.min(data.length, i + step));
    const head = Buffer.alloc(20 + fmt.length + 8);
    head.write("RIFF", 0, "ascii");
    head.writeUInt32LE(head.length - 8 + part.length, 4);
    head.write("WAVE", 8, "ascii");
    head.write("fmt ", 12, "ascii");
    head.writeUInt32LE(fmt.length, 16);
    fmt.copy(head, 20);
    head.write("data", 20 + fmt.length, "ascii");
    head.writeUInt32LE(part.length, 24 + fmt.length);
    out.push(Buffer.concat([head, part]));
  }
  return out;
}

/** The recording from Twilio (WAV), with the account's credentials. Only api.twilio.com is ever fetched. */
export async function fetchRecordingWav(recordingUrl: string, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null;
  if (new URL(recordingUrl).hostname !== "api.twilio.com") return null;
  const res = await fetcher(`${recordingUrl.replace(/\.(mp3|wav)$/, "")}.wav`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` } });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/** Type up one spoken answer (runs while the caller hears the hold clip). */
export async function transcribeAnswer(id: number, hints: string[], fetcher?: typeof fetch) {
  const [row] = await db.select().from(schema.spokenAnswers).where(eq(schema.spokenAnswers.id, id)).limit(1);
  if (!row || row.status !== "pending" || !row.recordingUrl) return;
  try {
    // Twilio may need a moment before the file is ready
    let wav: Buffer | null = null;
    for (let i = 0; i < 4 && !wav; i++) {
      wav = await fetchRecordingWav(row.recordingUrl, fetcher);
      if (!wav) await new Promise((r) => setTimeout(r, 400));
    }
    if (!wav) throw new Error("recording not available");
    const text = await recognize(wav, hints, fetcher);
    await db.update(schema.spokenAnswers).set({ text, status: "done" }).where(eq(schema.spokenAnswers.id, id));
  } catch (e) {
    await db.update(schema.spokenAnswers).set({ status: "failed", error: (e as Error).message.slice(0, 200) }).where(eq(schema.spokenAnswers.id, id));
  }
}

/**
 * Decision 13.3 (Abraham, Nov 30, 2026, 10:44 PM ET): a recorded delivery note is saved on its order as the audio
 * file plus the speech-to-text transcript. Runs once the file is ready (Twilio's recording callback); the same Google
 * Speech-to-Text Abraham turned on for spoken answers (nothing new switched on). Claimed once (off -> pending), so a
 * repeated callback never types it up twice. Without a key the note keeps its audio and says "off".
 */
export async function transcribeDeliveryNote(recordingSid: string, fetcher?: typeof fetch) {
  if (!sttActive()) return;
  const [row] = await db
    .update(schema.voicemails)
    .set({ transcriptionStatus: "pending" })
    .where(and(eq(schema.voicemails.recordingSid, recordingSid), eq(schema.voicemails.transcriptionStatus, "off")))
    .returning();
  if (!row?.recordingUrl) return;
  try {
    let wav: Buffer | null = null;
    for (let i = 0; i < 4 && !wav; i++) {
      wav = await fetchRecordingWav(row.recordingUrl, fetcher);
      if (!wav) await new Promise((r) => setTimeout(r, 400));
    }
    if (!wav) throw new Error("recording not available");
    // X3: a note over a minute is typed up in pieces of at most 55 seconds, joined in order
    const parts: string[] = [];
    for (const piece of wavPieces(wav)) parts.push(await recognize(piece, [], fetcher));
    const text = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    await db.update(schema.voicemails).set({ transcription: text || null, transcriptionStatus: text ? "completed" : "failed" }).where(eq(schema.voicemails.id, row.id));
  } catch {
    await db.update(schema.voicemails).set({ transcriptionStatus: "failed" }).where(eq(schema.voicemails.id, row.id));
  }
}

/** The spoken answers recorded on one call (the order page shows them with a play button). */
export async function spokenAnswersFor(callSid: string | null) {
  if (!callSid) return [];
  return db.select().from(schema.spokenAnswers).where(eq(schema.spokenAnswers.callSid, callSid)).orderBy(schema.spokenAnswers.id);
}

/** Run work after the reply is sent (Next.js after()); outside a request (tests) it just starts. */
export function runLater(fn: () => Promise<unknown>) {
  try {
    after(fn);
  } catch {
    void fn().catch(() => {});
  }
}

/** The soft hold clip played while the answer is typed up (made for us, no music rights involved). */
export const STT_HOLD_FILE = "/audio/stt-hold.wav";
/** How many hold clips (about 4 seconds each) before we give up and ask again. */
export const STT_MAX_WAITS = 4;

/*
 * Read-back in the Google voice (Abraham, Nov 13, 2026): never Twilio's Say for the read-back. The line is split
 * around its changing part: the fixed words ("We got", "If that's correct, press 1...") are made once with Google
 * Text-to-Speech and reused on every call; only the caller's own words are made fresh. Played with <Play>.
 */
const FIXED_KEY = "stt_readback_fixed";
const WORDS_KEY = "stt_readback_words";

/** "We got {text}. If that's correct..." -> ["We got", "{text}", "If that's correct..."] (empty parts dropped). */
export function splitLine(template: string): string[] {
  return template
    .split(/(\{\w+\})/)
    .map((p) => (/^\{\w+\}$/.test(p) ? p : p.replace(/^[\s.,;:!?]+/, "").trim()))
    .filter(Boolean);
}

async function googleAudio(key: string, wording: string, voice: string, fetcher: typeof fetch) {
  // The voice is part of what is stored, so changing the hotline voice makes fresh audio
  const stored = `${voice}|${wording}`;
  const have = await googleRecordingFor(key, stored);
  if (have) return have.id;
  const data = await synthesize(wording, voice, fetcher);
  return (await storeGoogleRecording(key, `${key}.mp3`, stored, data, null)).id;
}

/** Links to play, in order, for a line with one changing part filled in. Null when Google voice can't make it. */
export async function googleReadback(template: string, vars: Record<string, string>, fetcher: typeof fetch = fetch): Promise<string[] | null> {
  if (!googleTtsReady()) return null;
  const voice = googleVoiceName();
  try {
    const links: string[] = [];
    for (const part of splitLine(template)) {
      const v = part.match(/^\{(\w+)\}$/);
      const words = v ? vars[v[1]] : part;
      if (!words) continue;
      links.push(promptRecordingLink(await googleAudio(v ? WORDS_KEY : FIXED_KEY, v ? `${words}.` : part, voice, fetcher)));
    }
    return links;
  } catch (e) {
    console.error("[speech to text] Google voice read-back failed:", (e as Error).message);
    return null;
  }
}
