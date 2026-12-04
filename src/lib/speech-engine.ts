/**
 * Google Speech-to-Text as an option for every hotline step where the caller speaks (Abraham, Thursday, Dec 3, 2026,
 * 8:34 PM ET). Admin "Speech Recognition" (speechRecognition):
 *  - "twilio" (today, the default until Abraham picks): Twilio's own speech, nothing new runs.
 *  - "google": Google types up every speaking step.
 *  - "google_then_twilio": Google until this month's free minutes (googleSpeechFreeMinutes, 60) are used, then Twilio
 *    for the rest of the month. The count is ours (seconds of audio sent to Google, per step) and starts again on the
 *    1st of each month (Eastern).
 *
 * How it runs, with no new prompt and no dead air: the step's own Twilio speech gather plays exactly as today, and only
 * the caller's side of that one step is streamed (Twilio Media Streams, inbound track) to a small stream relay
 * (cloudflare/stt-stream-worker.js, the address in STT_STREAM_URL). When the gather ends, the stream is stopped; the
 * relay sends the audio here once, Google types it up (phone_call model, enhanced, phrase hints from the step's own
 * street, city or product hints) and the audio is dropped (never saved). Twilio's own result is the backup: on a Google
 * error, a timeout (googleSpeechTimeoutSeconds, 3) or empty words while the caller was heard, the step goes on with
 * Twilio's words, and the fallback is written to the history with the call SID.
 * Data logging stays OFF: nothing in the request opts in. Key: GOOGLE_STT_API_KEY (already in Vercel).
 * Until STT_STREAM_URL and the key are set, every mode runs as Twilio (today).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, like, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const SPEECH_MODES = ["twilio", "google", "google_then_twilio"] as const;
export type SpeechMode = (typeof SPEECH_MODES)[number];
export const STREAM_FIELD = "gstream:";
/** Google's one-request limit is about 1 minute of audio; a longer answer keeps its last 55 seconds. */
export const MAX_AUDIO_SECONDS = 55;
const BYTES_PER_SECOND = 8000; // Twilio streams 8 kHz mu-law, one byte a sample

type Env = Record<string, string | undefined>;

export function speechMode(s: Record<string, unknown>): SpeechMode {
  const m = String(s.speechRecognition ?? "twilio");
  return (SPEECH_MODES as readonly string[]).includes(m) ? (m as SpeechMode) : "twilio";
}
export function googleFreeMinutes(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.googleSpeechFreeMinutes ?? 60));
  return Number.isFinite(n) && n >= 0 ? Math.min(100_000, n) : 60;
}
export function googleTimeoutMs(s: Record<string, unknown>): number {
  const n = Number(s.googleSpeechTimeoutSeconds ?? 3);
  return Math.round((Number.isFinite(n) && n > 0 ? Math.min(10, Math.max(1, n)) : 3) * 1000);
}

/** The wait, kept 2 seconds inside the step deadline when the Owner set one (Phone Timing), at least 1 second. */
export function googleWaitMs(s: Record<string, unknown>): number {
  const d = Number(s.phoneStepDeadlineSeconds ?? 0);
  const deadline = Number.isFinite(d) && d >= 1 && d <= 14 ? d : 0;
  const wait = googleTimeoutMs(s);
  return deadline ? Math.max(1000, Math.min(wait, (deadline - 2) * 1000)) : wait;
}

/** The key and the stream relay are both set (otherwise every mode runs as Twilio). */
export function googleSpeechReady(env: Env = process.env): boolean {
  return Boolean(env.GOOGLE_STT_API_KEY && /^wss:\/\/[^\s]+$/.test(env.STT_STREAM_URL ?? "") && env.TWILIO_AUTH_TOKEN);
}

/** Which engine types up the next speaking step. Pure. */
export function engineFor(mode: SpeechMode, usedSeconds: number, freeMinutes: number, ready: boolean): "google" | "twilio" {
  if (!ready || mode === "twilio") return "twilio";
  if (mode === "google") return "google";
  return usedSeconds < freeMinutes * 60 ? "google" : "twilio";
}

/** Midnight Eastern on the 1st of this month (the counter starts again then). */
export async function monthStart(now = new Date()): Promise<Date> {
  const { eastern, easternMidnight } = await import("@/lib/payments-daily");
  return easternMidnight(`${eastern(now).date.slice(0, 7)}-01`);
}

/** Seconds of audio sent to Google this month (our own count). */
export async function googleSecondsThisMonth(now = new Date()): Promise<number> {
  const since = await monthStart(now);
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${schema.spokenAnswers.durationSec}), 0)` })
    .from(schema.spokenAnswers)
    .where(and(like(schema.spokenAnswers.field, `${STREAM_FIELD}%`), gte(schema.spokenAnswers.createdAt, since)));
  return Number(row?.n ?? 0);
}

/** This request's engine (one count per request, only when a Google mode is chosen). */
export async function engineForRequest(s: Record<string, unknown>, env: Env = process.env, now = new Date()): Promise<"google" | "twilio"> {
  const mode = speechMode(s);
  const ready = googleSpeechReady(env);
  if (mode !== "google_then_twilio" || !ready) return engineFor(mode, 0, googleFreeMinutes(s), ready);
  return engineFor(mode, await googleSecondsThisMonth(now), googleFreeMinutes(s), ready);
}

/** A short name for one step's stream (Twilio: letters, digits, dashes). */
export const streamName = (n = Date.now(), r = Math.random()) => `g${n.toString(36)}${Math.floor(r * 46656).toString(36).padStart(3, "0")}`;

/** The proof that a stream's audio really belongs to this call and step (the relay passes it through unchanged). */
export function streamToken(callSid: string, name: string, secret = process.env.TWILIO_AUTH_TOKEN ?? ""): string {
  return createHmac("sha256", `stt:${secret}`).update(`${callSid}|${name}`).digest("base64url");
}
export function tokenOk(callSid: string, name: string, token: string, secret = process.env.TWILIO_AUTH_TOKEN ?? ""): boolean {
  if (!secret || !token) return false;
  const want = Buffer.from(streamToken(callSid, name, secret));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Adds ?gs=<name> to a gather's action, so its answer is matched to the stream. Pure. */
export function withStreamParam(action: string, name: string): string {
  return `${action}${action.includes("?") ? "&" : "?"}gs=${encodeURIComponent(name)}`;
}

/** The phrase hints sent with the stream (the step's own list, kept short enough for a stream parameter). Pure. */
export function streamHints(hints: unknown): string {
  return String(hints ?? "").replace(/\s+/g, " ").trim().slice(0, 900);
}

/* ---------------------------------------------------------------- audio (never saved) */

const MULAW_TO_LINEAR = (() => {
  const t = new Int16Array(256);
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff;
    const sign = u & 0x80;
    const exp = (u >> 4) & 0x07;
    const man = u & 0x0f;
    let s = ((man << 3) + 0x84) << exp;
    s -= 0x84;
    t[i] = sign ? -s : s;
  }
  return t;
})();

/**
 * The caller's side streams from the moment the step starts, so it holds the quiet while the prompt played. Only the
 * part with the caller's voice (plus a little either side) is sent and counted. Pure.
 */
export function trimQuiet(audio: Buffer, threshold = 600, padMs = 300): Buffer {
  const frame = 160; // 20 ms
  let first = -1;
  let last = -1;
  for (let i = 0; i + frame <= audio.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) sum += Math.abs(MULAW_TO_LINEAR[audio[j]]);
    if (sum / frame >= threshold) {
      if (first < 0) first = i;
      last = i + frame;
    }
  }
  if (first < 0) return Buffer.alloc(0);
  const pad = (padMs / 1000) * BYTES_PER_SECOND;
  const from = Math.max(0, first - pad);
  const to = Math.min(audio.length, last + pad);
  const cut = audio.subarray(from, to);
  const max = MAX_AUDIO_SECONDS * BYTES_PER_SECOND;
  return cut.length > max ? cut.subarray(cut.length - max) : cut;
}
export const audioSeconds = (audio: Buffer) => Math.ceil(audio.length / BYTES_PER_SECOND);

/** Google Speech-to-Text v1 on the caller's mu-law audio. Data logging is never requested. */
export async function recognizeMulaw(audio: Buffer, hints: string, opts: { key?: string | null; timeoutMs: number; fetcher?: typeof fetch }): Promise<string> {
  const key = opts.key ?? process.env.GOOGLE_STT_API_KEY;
  if (!key) throw new Error("no key");
  const phrases = hints.split(",").map((h) => h.trim()).filter(Boolean).slice(0, 500);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs);
  try {
    const res = await (opts.fetcher ?? fetch)(`https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        config: { encoding: "MULAW", sampleRateHertz: 8000, audioChannelCount: 1, languageCode: "en-US", model: "phone_call", useEnhanced: true, profanityFilter: false, ...(phrases.length ? { speechContexts: [{ phrases }] } : {}) },
        audio: { content: audio.toString("base64") },
      }),
    });
    if (!res.ok) throw new Error(`Google answered ${res.status}`);
    const j = (await res.json()) as { results?: { alternatives?: { transcript?: string }[] }[] };
    return (j.results ?? []).map((r) => r.alternatives?.[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
  } finally {
    clearTimeout(t);
  }
}

/**
 * The relay's one delivery for a step: checked, trimmed, typed up, counted. Only the words and the seconds are kept
 * (the words are cleared as soon as the step reads them); the audio is never stored.
 */
export async function receiveStreamAudio(
  input: { callSid: string; name: string; token: string; hints: string; audio: Buffer },
  deps: { secret?: string; timeoutMs?: number; fetcher?: typeof fetch; key?: string | null } = {},
): Promise<{ ok: boolean; status?: "done" | "failed"; seconds?: number }> {
  if (!/^[A-Za-z0-9]{10,64}$/.test(input.callSid) || !/^g[a-z0-9]{3,20}$/.test(input.name)) return { ok: false };
  if (!tokenOk(input.callSid, input.name, input.token, deps.secret)) return { ok: false };
  const field = `${STREAM_FIELD}${input.name}`;
  const [seen] = await db.select({ id: schema.spokenAnswers.id }).from(schema.spokenAnswers).where(and(eq(schema.spokenAnswers.callSid, input.callSid), eq(schema.spokenAnswers.field, field))).limit(1);
  if (seen) return { ok: true }; // delivered once
  const audio = trimQuiet(input.audio);
  const seconds = audioSeconds(audio);
  const [row] = await db.insert(schema.spokenAnswers).values({ callSid: input.callSid, field, durationSec: seconds, status: "pending" }).returning({ id: schema.spokenAnswers.id });
  if (!seconds) {
    await db.update(schema.spokenAnswers).set({ status: "done", text: "" }).where(eq(schema.spokenAnswers.id, row.id));
    return { ok: true, status: "done", seconds };
  }
  try {
    const text = await recognizeMulaw(audio, input.hints, { key: deps.key, timeoutMs: deps.timeoutMs ?? 8000, fetcher: deps.fetcher });
    await db.update(schema.spokenAnswers).set({ status: "done", text }).where(eq(schema.spokenAnswers.id, row.id));
    return { ok: true, status: "done", seconds };
  } catch (e) {
    await db.update(schema.spokenAnswers).set({ status: "failed", error: (e as Error).message.slice(0, 200) }).where(eq(schema.spokenAnswers.id, row.id));
    return { ok: true, status: "failed", seconds };
  }
}

export type FallbackReason = "error" | "timeout" | "empty";

/** Which words the step uses: Google's, or Twilio's with the reason it fell back. Pure. */
export function pickWords(google: { status: "done" | "failed" | "missing"; text: string | null; seconds: number }, twilioText: string): { text: string; engine: "google" | "twilio"; fallback: FallbackReason | null } {
  if (google.status === "failed") return { text: twilioText, engine: "twilio", fallback: "error" };
  if (google.status === "missing") return { text: twilioText, engine: "twilio", fallback: "timeout" };
  const g = (google.text ?? "").trim();
  if (g) return { text: g, engine: "google", fallback: null };
  // empty words: a fallback only when the caller was heard (by Google's audio or by Twilio); a silent step stays silent
  if (google.seconds > 0 || twilioText.trim()) return { text: twilioText, engine: "twilio", fallback: "empty" };
  return { text: "", engine: "google", fallback: null };
}

/**
 * The gather's answer arrived: stop that step's stream, wait (up to the Admin timeout) for Google's words, and use them;
 * otherwise Twilio's. The words are cleared from the row once read; only the seconds stay for the monthly count.
 */
export async function resolveStepWords(
  input: { callSid: string; name: string; twilioText: string; digits?: string; step: string },
  deps: { timeoutMs: number; stop?: (callSid: string, name: string) => Promise<void>; sleep?: (ms: number) => Promise<void>; now?: () => number } = { timeoutMs: 3000 },
): Promise<{ text: string; engine: "google" | "twilio"; fallback: FallbackReason | null }> {
  const stop = deps.stop ?? stopStream;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  await stop(input.callSid, input.name).catch(() => undefined);
  // a key ends the step (star = back, 9 = type it): nothing to type up; pound = "done talking", so the words count
  if (input.digits && input.digits !== "#") return { text: input.twilioText, engine: "twilio", fallback: null };
  const field = `${STREAM_FIELD}${input.name}`;
  const end = now() + deps.timeoutMs;
  let row: { id: number; status: string; text: string | null; durationSec: number | null } | undefined;
  for (;;) {
    [row] = await db
      .select({ id: schema.spokenAnswers.id, status: schema.spokenAnswers.status, text: schema.spokenAnswers.text, durationSec: schema.spokenAnswers.durationSec })
      .from(schema.spokenAnswers)
      .where(and(eq(schema.spokenAnswers.callSid, input.callSid), eq(schema.spokenAnswers.field, field)))
      .limit(1);
    if (row && row.status !== "pending") break;
    if (now() >= end) break;
    await sleep(150);
  }
  const g = !row || row.status === "pending" ? { status: "missing" as const, text: null, seconds: row?.durationSec ?? 0 } : { status: row.status === "failed" ? ("failed" as const) : ("done" as const), text: row.text, seconds: row.durationSec ?? 0 };
  const out = pickWords(g, input.twilioText);
  if (row) await db.update(schema.spokenAnswers).set({ text: null, status: row.status === "pending" ? "late" : "used" }).where(eq(schema.spokenAnswers.id, row.id));
  if (out.fallback) {
    await db.insert(schema.auditLog).values({ userId: null, action: "phone.speech_fallback", entityType: "call", entityId: input.callSid, after: { step: input.step, stream: input.name, reason: out.fallback } });
  }
  return out;
}

/** Streams whose step ended without an answer: marked first (so their audio is never typed up or counted), then stopped. */
export async function abandonStreams(callSid: string, names: string[], stop: (callSid: string, name: string) => Promise<void> = stopStream): Promise<void> {
  for (const name of names) {
    if (!/^g[a-z0-9]{3,20}$/.test(name)) continue;
    const field = `${STREAM_FIELD}${name}`;
    const [seen] = await db.select({ id: schema.spokenAnswers.id }).from(schema.spokenAnswers).where(and(eq(schema.spokenAnswers.callSid, callSid), eq(schema.spokenAnswers.field, field))).limit(1);
    if (!seen) await db.insert(schema.spokenAnswers).values({ callSid, field, durationSec: 0, status: "skipped" });
    await stop(callSid, name).catch(() => undefined);
  }
}

/** Stops one step's stream at Twilio (the relay then sends that step's audio). */
export async function stopStream(callSid: string, name: string): Promise<void> {
  const { getTwilio } = await import("@/lib/twilio-client");
  const client = getTwilio();
  if (!client) return;
  await client.calls(callSid).streams(name).update({ status: "stopped" });
}
