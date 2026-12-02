/**
 * New plan 9A item 8 (Abraham, Dec 2, 2026): pauses of any length. A silent WAV clip in the same format as the pause
 * files in public/audio (mono, 16-bit, 8 kHz), so a pause length changed in Admin plays exactly that long. The three
 * lengths with their own file (300, 500, 750 ms) keep using it, so with nothing changed the phone plays the same files.
 */
export const SILENCE_MIN_MS = 100;
export const SILENCE_MAX_MS = 10_000;
const FILES: Record<number, string> = { 300: "/audio/pause-300ms.wav", 500: "/audio/pause-500ms.wav", 750: "/audio/pause-750ms.wav" };

export function silenceWav(ms: number): Uint8Array<ArrayBuffer> {
  const frames = Math.round((Math.min(Math.max(ms, SILENCE_MIN_MS), SILENCE_MAX_MS) * 8000) / 1000);
  const data = frames * 2;
  const b = new ArrayBuffer(44 + data);
  const v = new DataView(b);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + data, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, data, true);
  return new Uint8Array(b);
}

/** The path of a silent clip of `ms` milliseconds: the file for 300, 500 and 750 ms, else the generated clip. */
export function silencePath(ms: number): string {
  const n = Math.round(Math.min(Math.max(ms, SILENCE_MIN_MS), SILENCE_MAX_MS));
  return FILES[n] ?? `/api/voice-audio/silence/${n}`;
}
