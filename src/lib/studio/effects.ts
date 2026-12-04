import * as E from "@/lib/studio/engine";

/**
 * Recording Studio sound tools (items 21 and 25). Pure code like the engine: every tool returns a new clip.
 * Reverb is offered but off unless the Owner adds it.
 */
type Clip = E.Clip;

/** A second-order filter (RBJ biquad). */
type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };
function design(kind: "highpass" | "lowpass" | "peak" | "lowshelf" | "highshelf" | "bandpass", rate: number, freq: number, q = 0.707, gainDb = 0): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * Math.min(freq, rate / 2 - 1)) / rate;
  const cos = Math.cos(w);
  const sin = Math.sin(w);
  const alpha = sin / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (kind === "highpass") { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; }
  else if (kind === "lowpass") { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; }
  else if (kind === "bandpass") { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; }
  else if (kind === "peak") { b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A; }
  else {
    const s = 2 * Math.sqrt(A) * alpha;
    if (kind === "lowshelf") { b0 = A * (A + 1 - (A - 1) * cos + s); b1 = 2 * A * (A - 1 - (A + 1) * cos); b2 = A * (A + 1 - (A - 1) * cos - s); a0 = A + 1 + (A - 1) * cos + s; a1 = -2 * (A - 1 + (A + 1) * cos); a2 = A + 1 + (A - 1) * cos - s; }
    else { b0 = A * (A + 1 + (A - 1) * cos + s); b1 = -2 * A * (A - 1 + (A + 1) * cos); b2 = A * (A + 1 + (A - 1) * cos - s); a0 = A + 1 - (A - 1) * cos + s; a1 = 2 * (A - 1 - (A + 1) * cos); a2 = A + 1 - (A - 1) * cos - s; }
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
function filter(data: Float32Array, f: Biquad): Float32Array {
  const out = new Float32Array(data.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = f.b0 * x + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    out[i] = y;
  }
  return out;
}
const clamp = (d: Float32Array) => { for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, d[i])); return d; };

export const EQ_PRESETS = {
  /** Phone Clear: low rumble off, the words a little brighter where a phone carries them best */
  phoneClear: [["highpass", 250, 0.707, 0], ["peak", 2500, 1, 4], ["lowpass", 3600, 0.707, 0]],
  /** Warm: a little more body, a little less hiss */
  warm: [["highpass", 80, 0.707, 0], ["lowshelf", 250, 0.707, 3], ["highshelf", 5000, 0.707, -3]],
} as const satisfies Record<string, readonly (readonly [Parameters<typeof design>[0], number, number, number])[]>;
export const EQ_LABELS: Record<keyof typeof EQ_PRESETS, string> = { phoneClear: "Phone Clear", warm: "Warm" };

export function eq(c: Clip, preset: keyof typeof EQ_PRESETS): Clip {
  let d = c.data;
  for (const [k, f, q, g] of EQ_PRESETS[preset]) d = filter(d, design(k, c.rate, f, q, g));
  return E.clip(c.rate, clamp(Float32Array.from(d)));
}

/** Level follower (fast attack, slower release) for the compressor, gate and de-esser. */
function envelope(d: Float32Array, rate: number, attackMs: number, releaseMs: number): Float32Array {
  const a = Math.exp(-1 / ((rate * attackMs) / 1000));
  const r = Math.exp(-1 / ((rate * releaseMs) / 1000));
  const out = new Float32Array(d.length);
  let e = 0;
  for (let i = 0; i < d.length; i++) {
    const x = Math.abs(d[i]);
    e = x > e ? a * e + (1 - a) * x : r * e + (1 - r) * x;
    out[i] = e;
  }
  return out;
}

/** Compressor: above the threshold, the level rises only 1/ratio as fast; makeup gain after. */
export function compress(c: Clip, thresholdDb = -20, ratio = 3, makeupDb = 0): Clip {
  const env = envelope(c.data, c.rate, 5, 80);
  const out = new Float32Array(c.data.length);
  for (let i = 0; i < out.length; i++) {
    const lvl = E.toDb(env[i]);
    const over = lvl - thresholdDb;
    const g = over > 0 ? -over * (1 - 1 / ratio) : 0;
    out[i] = c.data[i] * E.fromDb(g + makeupDb);
  }
  return E.clip(c.rate, clamp(out));
}

/** Limiter: nothing louder than the ceiling (looks 5 ms ahead so peaks are caught in time). */
export function limit(c: Clip, ceilingDb = -1): Clip {
  const ceil = E.fromDb(ceilingDb);
  const ahead = Math.round(c.rate * 0.005);
  const need = new Float32Array(c.data.length);
  for (let i = 0; i < need.length; i++) {
    const x = Math.abs(c.data[i]);
    need[i] = x > ceil ? ceil / x : 1;
  }
  // the gain at each point is the smallest needed within the next few milliseconds, smoothed back up
  const out = new Float32Array(c.data.length);
  const rel = Math.exp(-1 / (c.rate * 0.05));
  let g = 1;
  for (let i = 0; i < out.length; i++) {
    let m = 1;
    for (let j = i; j < Math.min(need.length, i + ahead); j++) if (need[j] < m) m = need[j];
    g = m < g ? m : rel * g + (1 - rel) * m;
    out[i] = Math.max(-ceil, Math.min(ceil, c.data[i] * g));
  }
  return E.clip(c.rate, out);
}

/** Noise reduction: a gate that lowers the quiet parts between words (the hiss under no speech). */
export function reduceNoise(c: Clip, amountDb = 12, thresholdDb?: number): Clip {
  // the noise floor is the level of the quietest tenth of 20 ms windows
  const win = Math.max(1, Math.round(c.rate * 0.02));
  const lv: number[] = [];
  for (let i = 0; i + win <= c.data.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += c.data[j] * c.data[j];
    lv.push(Math.sqrt(s / win));
  }
  lv.sort((a, b) => a - b);
  const floor = lv[Math.floor(lv.length * 0.1)] ?? 0;
  const th = thresholdDb != null ? E.fromDb(thresholdDb) : Math.max(floor * 3, 0.002);
  const env = envelope(c.data, c.rate, 2, 120);
  const low = E.fromDb(-Math.abs(amountDb));
  const out = new Float32Array(c.data.length);
  let g = 1;
  const smooth = Math.exp(-1 / (c.rate * 0.01));
  for (let i = 0; i < out.length; i++) {
    const target = env[i] >= th ? 1 : low;
    g = smooth * g + (1 - smooth) * target;
    out[i] = c.data[i] * g;
  }
  return E.clip(c.rate, out);
}

/** De-ess: softens sharp "s" sounds (the 5 to 9 kHz band) only while they are loud. */
export function deEss(c: Clip, thresholdDb = -30, reductionDb = 8): Clip {
  if (c.rate < 16000) return E.clip(c.rate, c.data.slice());
  const band = filter(c.data, design("bandpass", c.rate, 6500, 1.2));
  const env = envelope(band, c.rate, 1, 40);
  const th = E.fromDb(thresholdDb);
  const out = new Float32Array(c.data.length);
  for (let i = 0; i < out.length; i++) {
    const over = env[i] > th ? Math.min(1, (E.toDb(env[i]) - thresholdDb) / 12) : 0;
    const g = E.fromDb(-reductionDb * over);
    out[i] = c.data[i] - band[i] * (1 - g);
  }
  return E.clip(c.rate, clamp(out));
}

/** Remove clicks: a sample that jumps far from both neighbours is replaced by a smooth line between them. */
export function removeClicks(c: Clip, sensitivity = 6): Clip {
  const d = c.data.slice();
  // the typical step size, to know what counts as a jump
  let sum = 0;
  for (let i = 1; i < d.length; i++) sum += Math.abs(d[i] - d[i - 1]);
  const avg = sum / Math.max(1, d.length - 1);
  const limitStep = Math.max(0.05, avg * sensitivity);
  let fixed = 0;
  for (let i = 2; i < d.length - 2; i++) {
    const pred = (d[i - 1] + d[i + 1]) / 2;
    if (Math.abs(d[i] - pred) > limitStep && Math.abs(d[i] - d[i - 1]) > limitStep && Math.abs(d[i] - d[i + 1]) > limitStep) {
      d[i] = pred;
      fixed++;
    }
  }
  return Object.assign(E.clip(c.rate, d), { fixed });
}

/** Pitch up or down in semitones, keeping the length (resample, then stretch back with the pitch-safe speed). */
export function pitch(c: Clip, semitones: number): Clip {
  const st = Math.max(-12, Math.min(12, Math.round(semitones * 2) / 2));
  if (!st || !c.data.length) return E.clip(c.rate, c.data.slice());
  const f = 2 ** (st / 12);
  // play f times faster at the same rate = pitch up by f, shorter by f; then make it f times longer at the same pitch
  const sped = E.clip(c.rate, E.resample(E.clip(c.rate * f, c.data), c.rate).data);
  const back = E.speed(sped, Math.round(100 / f));
  const n = c.data.length;
  const out = new Float32Array(n);
  out.set(back.data.subarray(0, n));
  return E.clip(c.rate, out);
}

/** A small room sound (off by default): a few feedback echoes mixed in at `wet` (0 to 1). */
export function reverb(c: Clip, wet = 0.15, roomMs = 60): Clip {
  const delays = [1, 1.37, 1.71, 2.13].map((k) => Math.round(((roomMs * k) / 1000) * c.rate));
  const out = c.data.slice();
  const tail = new Float32Array(c.data.length);
  for (const dl of delays) {
    const buf = new Float32Array(c.data.length);
    for (let i = 0; i < buf.length; i++) buf[i] = c.data[i] + (i >= dl ? buf[i - dl] * 0.5 : 0);
    for (let i = 0; i < buf.length; i++) tail[i] += buf[i] / delays.length;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] * (1 - wet) + tail[i] * wet;
  return E.clip(c.rate, clamp(out));
}

/* ---------- multi-track timeline (item 21) ---------- */
export type TrackClip = { id: string; name: string; clip: Clip; start: number; gainDb?: number };
export type Track = { name: string; kind: "voice" | "music" | "effects"; clips: TrackClip[]; gainDb?: number; mute?: boolean };
export type Marker = { at: number; name: string };

export const SNAP = 0.1;
export const snap = (t: number, on = true, step = SNAP) => (on ? Math.round(t / step) * step : t);

/** Everything on the tracks mixed into one clip (muted tracks are left out). */
export function renderTracks(tracks: Track[], rate: number): Clip {
  let end = 0;
  for (const t of tracks) if (!t.mute) for (const c of t.clips) end = Math.max(end, c.start + E.seconds(c.clip));
  const out = new Float32Array(Math.round(end * rate));
  for (const t of tracks) {
    if (t.mute) continue;
    for (const c of t.clips) {
      const src = c.clip.rate === rate ? c.clip : E.resample(c.clip, rate);
      const g = E.fromDb((t.gainDb ?? 0) + (c.gainDb ?? 0));
      const at = Math.round(c.start * rate);
      for (let i = 0; i < src.data.length && at + i < out.length; i++) out[at + i] += src.data[i] * g;
    }
  }
  return E.clip(rate, clamp(out));
}

/** Ripple delete: the clip is removed and every later clip on that track moves up to close the gap. */
export function rippleDelete(track: Track, clipId: string): Track {
  const c = track.clips.find((x) => x.id === clipId);
  if (!c) return track;
  const len = E.seconds(c.clip);
  return { ...track, clips: track.clips.filter((x) => x.id !== clipId).map((x) => (x.start > c.start ? { ...x, start: Math.max(0, Math.round((x.start - len) * 1000) / 1000) } : x)) };
}

/** Move a clip to a new start (snapped to 0.1 s when snap is on; never before 0). */
export function moveClip(track: Track, clipId: string, start: number, snapOn = true): Track {
  return { ...track, clips: track.clips.map((x) => (x.id === clipId ? { ...x, start: Math.max(0, Math.round(snap(start, snapOn) * 1000) / 1000) } : x)) };
}

/** Markers kept in time order with clean names. */
export const cleanMarkers = (m: Marker[]) => m.filter((x) => Number.isFinite(x.at) && x.at >= 0).map((x) => ({ at: Math.round(x.at * 1000) / 1000, name: String(x.name).trim().slice(0, 60) || "Marker" })).sort((a, b) => a.at - b.at);
