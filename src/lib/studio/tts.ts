import * as E from "@/lib/studio/engine";
import { checkText, isStudioVoice, plainWords, textBlocked, type TextCheck } from "@/lib/studio/text";

/**
 * Recording Studio, Make from Text (items 11, 22, 23, 24). Uses Google Text-to-Speech, which costs money past the free
 * allowance, so it works only while the Owner's existing paid switch makeRecordingOn is on (Off today) and the Google
 * key is in Vercel. Price (Google's list price, Chirp 3 HD voices): the first 1 million characters each month are
 * free, then $30 per 1 million characters (about $0.003 for a 100-character line).
 *
 * The clip and its exact words stay a DRAFT until Abraham confirms them, and like every studio file it reaches callers
 * only through Save to Slot and then Use This One.
 */
export const TTS_PRICE = "Google Text-to-Speech, Chirp 3 HD voices: first 1 million characters a month free, then $30 per 1 million characters (about $0.003 for a 100-character line).";
export const TTS_RATE = 24000;

export type TtsPart = { text: string; rate: number; stress: boolean; pauseAfter: number };

/** The text with its marks ([pause 0.5], *word*, {slow: ...}) as parts to make one by one and join. */
export function ttsParts(text: string, baseSpeed = 100): TtsPart[] {
  const parts: TtsPart[] = [];
  const base = E.cleanSpeed(baseSpeed) / 100;
  const pieces = text.split(/(\[pause\s+[\d.]+\])/i);
  for (const p of pieces) {
    const pause = p.match(/^\[pause\s+([\d.]+)\]$/i);
    if (pause) {
      if (parts.length) parts[parts.length - 1].pauseAfter += E.cleanGap(pause[1]);
      else parts.push({ text: "", rate: base, stress: false, pauseAfter: E.cleanGap(pause[1]) });
      continue;
    }
    for (const q of p.split(/(\{(?:slow|fast|\d{2,3}%):[^}]*\}|\*[^*\s][^*]*\*)/i)) {
      if (!q.trim()) continue;
      const sp = q.match(/^\{(slow|fast|(\d{2,3})%):\s*([^}]*)\}$/i);
      const st = q.match(/^\*([^*]+)\*$/);
      if (sp) parts.push({ text: sp[3].trim(), rate: base * (sp[2] ? Math.min(200, Math.max(50, Number(sp[2]))) / 100 : sp[1].toLowerCase() === "slow" ? 0.9 : 1.1), stress: false, pauseAfter: 0 });
      else if (st) parts.push({ text: st[1].trim(), rate: base, stress: true, pauseAfter: 0 });
      else parts.push({ text: q.trim(), rate: base, stress: false, pauseAfter: 0 });
    }
  }
  // neighbouring plain parts at the same speed are made in one go (a more natural sound)
  const merged: TtsPart[] = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && last.text && !last.stress && !p.stress && last.rate === p.rate && last.pauseAfter === 0 && p.text) {
      last.text = `${last.text} ${p.text}`;
      last.pauseAfter = p.pauseAfter;
    } else merged.push({ ...p });
  }
  return merged;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One part from Google as raw sound (LINEAR16 WAV at 24 kHz), so parts can be joined exactly. */
export async function googleWav(text: string, voice: string, rate: number, stress: boolean, fetcher: typeof fetch = fetch): Promise<E.Clip> {
  const input = stress ? { ssml: `<speak><emphasis level="strong">${esc(text)}</emphasis></speak>` } : { text };
  const res = await fetcher(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(process.env.GOOGLE_TTS_API_KEY ?? "")}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input, voice: { languageCode: voice.slice(0, 5), name: voice }, audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: TTS_RATE, ...(Math.abs(rate - 1) > 0.001 ? { speakingRate: Math.round(rate * 100) / 100 } : {}) } }),
  });
  if (!res.ok) throw new Error(`Google voice didn't answer (${res.status}).`);
  const { audioContent } = (await res.json()) as { audioContent?: string };
  const bytes = Buffer.from(audioContent ?? "", "base64");
  if (!bytes.length) throw new Error("Google voice sent back no audio.");
  await (await import("@/lib/tts-tally")).addTtsChars(text.length);
  const c = E.decodeWav(new Uint8Array(bytes));
  return c.rate === TTS_RATE ? c : E.resample(c, TTS_RATE);
}

export type MakeResult = { ok: true; id: number; checks: TextCheck[] } | { ok: false; message: string; checks: TextCheck[] };

/** Why a clip cannot be made now (the paid switch, the key), or null. */
export async function ttsRefusal(): Promise<string | null> {
  const { getSettings } = await import("@/lib/settings");
  const { makeRecordingRefusal } = await import("@/lib/make-recording");
  return makeRecordingRefusal((await getSettings()).makeRecordingOn === true);
}

/**
 * Make a clip from text: the checks first (a "stop" check refuses), the pronunciation list applied to every part
 * (item 23), each part made in the chosen voice and speed, pauses as exact silence, then saved as a new studio file
 * (source tts) with the exact text kept as a draft.
 */
export async function makeClipFromText(o: { text: string; voice: string; speed: number; name?: string; overrideWarnings?: boolean }, userId: number | null, fetcher: typeof fetch = fetch): Promise<MakeResult> {
  const text = o.text.trim().slice(0, 4000);
  const checks = checkText(plainWords(text));
  if (textBlocked(checks)) return { ok: false, message: checks.filter((c) => c.level === "stop").map((c) => c.message).join(" "), checks };
  if (checks.length && !o.overrideWarnings) return { ok: false, message: `Check the words first: ${checks.map((c) => c.message).join(" ")} Press Make Anyway to go on.`, checks };
  if (!isStudioVoice(o.voice)) return { ok: false, message: "Choose an English Google voice.", checks };
  const refusal = await ttsRefusal();
  if (refusal) return { ok: false, message: refusal, checks };
  const { getSettings } = await import("@/lib/settings");
  const { applyPronunciations, pronunciationList } = await import("@/lib/pronunciation");
  const list = pronunciationList((await getSettings()) as unknown as Record<string, unknown>);
  const made: E.Clip[] = [];
  try {
    for (const p of ttsParts(text, o.speed)) {
      if (p.text) made.push(await googleWav(applyPronunciations(p.text, list), o.voice, p.rate, p.stress, fetcher));
      if (p.pauseAfter) made.push(E.silence(TTS_RATE, p.pauseAfter));
    }
  } catch (e) {
    return { ok: false, message: `${(e as Error).message} Nothing was made.`, checks };
  }
  const clip = E.concat(made, TTS_RATE);
  const { saveStudioFile } = await import("@/lib/studio/store");
  const f = await saveStudioFile(
    { name: o.name?.trim() || plainWords(text).slice(0, 60), source: "tts", voice: o.voice, speedPercent: E.cleanSpeed(o.speed), text, seconds: E.seconds(clip), note: `Made from text (${o.voice}, ${E.cleanSpeed(o.speed)}%)` },
    E.encodeWav(clip),
    userId,
  );
  return { ok: true, id: f.id, checks };
}

/** Item 22: one word made again in the same voice and speed, to put in place of the selected word in the editor. */
export async function makeWord(word: string, voice: string, speed: number, fetcher: typeof fetch = fetch): Promise<{ ok: true; wav: Uint8Array } | { ok: false; message: string }> {
  const w = word.trim().slice(0, 100);
  if (!w) return { ok: false, message: "Type the word." };
  if (!isStudioVoice(voice)) return { ok: false, message: "Choose an English Google voice." };
  const refusal = await ttsRefusal();
  if (refusal) return { ok: false, message: refusal };
  const { getSettings } = await import("@/lib/settings");
  const { applyPronunciations, pronunciationList } = await import("@/lib/pronunciation");
  try {
    const c = await googleWav(applyPronunciations(w, pronunciationList((await getSettings()) as unknown as Record<string, unknown>)), voice, E.cleanSpeed(speed) / 100, false, fetcher);
    return { ok: true, wav: E.encodeWav(E.trimSilence(c, 0.01, 0.02)) };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Item 22: where each word is in a clip made from text, estimated from the gaps of silence and the word lengths. */
export function wordTimes(c: E.Clip, words: string[], threshold = 0.02): { word: string; from: number; to: number }[] {
  if (!words.length || !c.data.length) return [];
  const b = E.soundBounds(c, threshold);
  if (!b) return [];
  // the quiet gaps inside the sound (at least 60 ms) are the most likely word breaks
  const win = Math.round(c.rate * 0.01);
  const quiet: number[] = [];
  let run = 0;
  for (let i = Math.round(b.from * c.rate); i < Math.round(b.to * c.rate); i += win) {
    let p = 0;
    for (let j = i; j < Math.min(i + win, c.data.length); j++) p = Math.max(p, Math.abs(c.data[j]));
    if (p < threshold) run++;
    else {
      if (run >= 6) quiet.push((i - (run * win) / 2) / c.rate);
      run = 0;
    }
  }
  // the expected break points from word lengths, each moved to the nearest quiet gap when one is close
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  const span = b.to - b.from;
  let acc = 0;
  const cuts: number[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    acc += words[i].length + 1;
    const guess = b.from + (acc / total) * span;
    const near = quiet.reduce((best, q) => (Math.abs(q - guess) < Math.abs(best - guess) ? q : best), Infinity);
    cuts.push(Math.abs(near - guess) < span / words.length / 2 ? near : guess);
  }
  const edges = [b.from, ...cuts.sort((x, y) => x - y), b.to];
  return words.map((w, i) => ({ word: w, from: Math.round(edges[i] * 1000) / 1000, to: Math.round(edges[i + 1] * 1000) / 1000 }));
}
