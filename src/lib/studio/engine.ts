/**
 * Recording Studio engine (Abraham's Recording Studio spec, Dec 4, 2026). Pure code with no browser or server parts,
 * so the same functions run in the Admin page (with Web Audio for playing and decoding) and in the tests.
 *
 * A clip is mono sound: `{ rate, data }`, where data holds samples from -1 to 1. Every edit returns a NEW clip; the
 * clip it started from is never changed (the original file is never changed either: every save is a new version).
 * Times are in seconds; selections are `{ from, to }` in seconds and are clamped to the clip.
 */
export type Clip = { rate: number; data: Float32Array };
export type Sel = { from: number; to: number };

export const clip = (rate: number, data: Float32Array | number[]): Clip => ({ rate, data: data instanceof Float32Array ? data : Float32Array.from(data) });
export const seconds = (c: Clip) => c.data.length / c.rate;
export const silence = (rate: number, sec: number): Clip => clip(rate, new Float32Array(Math.max(0, Math.round(sec * rate))));
const at = (c: Clip, t: number) => Math.min(c.data.length, Math.max(0, Math.round(t * c.rate)));
const range = (c: Clip, s: Sel) => {
  const a = at(c, Math.min(s.from, s.to));
  const b = at(c, Math.max(s.from, s.to));
  return [a, b] as const;
};

/** One clip from several, one after the other (all at the first clip's rate; others are resampled). */
export function concat(clips: Clip[], rate = clips[0]?.rate ?? 24000): Clip {
  const parts = clips.map((c) => (c.rate === rate ? c : resample(c, rate)));
  const out = new Float32Array(parts.reduce((n, c) => n + c.data.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p.data, o);
    o += p.data.length;
  }
  return clip(rate, out);
}

/** The selected part. */
export function copy(c: Clip, s: Sel): Clip {
  const [a, b] = range(c, s);
  return clip(c.rate, c.data.slice(a, b));
}

/** Cut: the clip without the selected part (the rest closes up: "ripple delete"). */
export function cut(c: Clip, s: Sel): Clip {
  const [a, b] = range(c, s);
  return concat([clip(c.rate, c.data.slice(0, a)), clip(c.rate, c.data.slice(b))], c.rate);
}

/** Split at one or more points into separate clips. */
export function split(c: Clip, points: number[]): Clip[] {
  const cuts = [...new Set(points.map((p) => at(c, p)))].filter((p) => p > 0 && p < c.data.length).sort((x, y) => x - y);
  const edges = [0, ...cuts, c.data.length];
  return edges.slice(0, -1).map((e, i) => clip(c.rate, c.data.slice(e, edges[i + 1])));
}

/** Insert another clip at a point (paste or insert). */
export function insert(c: Clip, t: number, piece: Clip): Clip {
  const p = at(c, t);
  return concat([clip(c.rate, c.data.slice(0, p)), piece, clip(c.rate, c.data.slice(p))], c.rate);
}

/** Replace the selected part with another clip (paste over a selection). */
export function replace(c: Clip, s: Sel, piece: Clip): Clip {
  const [a, b] = range(c, s);
  return concat([clip(c.rate, c.data.slice(0, a)), piece, clip(c.rate, c.data.slice(b))], c.rate);
}

/** Silence added at a point. */
export const insertSilence = (c: Clip, t: number, sec: number) => insert(c, t, silence(c.rate, sec));

export const GAP_MIN = 0;
export const GAP_MAX = 3;
/** A gap in seconds, 0 to 3, in steps of 0.1. */
export const cleanGap = (g: unknown) => {
  const n = Number(g);
  return Number.isFinite(n) ? Math.round(Math.min(GAP_MAX, Math.max(GAP_MIN, n)) * 10) / 10 : 0;
};

/** Join clips in this order with the silence between each pair (one gap for all, or one per joint). */
export function join(clips: Clip[], gaps: number | number[] = 0, rate = clips[0]?.rate ?? 24000): Clip {
  const parts: Clip[] = [];
  clips.forEach((c, i) => {
    if (i > 0) parts.push(silence(rate, cleanGap(Array.isArray(gaps) ? gaps[i - 1] ?? 0 : gaps)));
    parts.push(c);
  });
  return concat(parts, rate);
}

/** Loudest sample (0 to 1). */
export function peak(c: Clip, s?: Sel): number {
  const [a, b] = s ? range(c, s) : [0, c.data.length];
  let p = 0;
  for (let i = a; i < b; i++) p = Math.max(p, Math.abs(c.data[i]));
  return p;
}

/** Average loudness (root mean square, 0 to 1) of the parts that are not silent. */
export function rms(c: Clip, floor = 0.003): number {
  let sum = 0;
  let n = 0;
  for (const v of c.data) {
    if (Math.abs(v) < floor) continue;
    sum += v * v;
    n++;
  }
  return n ? Math.sqrt(sum / n) : 0;
}

export const toDb = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
export const fromDb = (db: number) => 10 ** (db / 20);

/** Louder or softer by a number of decibels (the whole clip or a selection); never past full scale. */
export function gain(c: Clip, db: number, s?: Sel): Clip {
  const g = fromDb(db);
  const out = c.data.slice();
  const [a, b] = s ? range(c, s) : [0, out.length];
  for (let i = a; i < b; i++) out[i] = Math.max(-1, Math.min(1, out[i] * g));
  return clip(c.rate, out);
}

/** The loudest point at a set level (default -1 dB). */
export function normalizePeak(c: Clip, targetDb = -1): Clip {
  const p = peak(c);
  return p > 0 ? gain(c, targetDb - toDb(p)) : c;
}

/**
 * Phone loudness (item 26): every recording at the same average loudness (default -20 dB RMS of the spoken parts),
 * with the loudest point held under -1 dB so nothing distorts on the line.
 */
export const PHONE_LOUDNESS_DB = -20;
export function normalizeLoudness(c: Clip, targetDb = PHONE_LOUDNESS_DB, ceilingDb = -1): Clip {
  let out = c;
  // measured twice: the silence floor counts a slightly different share of the sound once the level has moved
  for (let pass = 0; pass < 2; pass++) {
    const r = rms(out);
    if (!r) return out;
    let db = targetDb - toDb(r);
    const p = peak(out);
    if (p > 0 && toDb(p) + db > ceilingDb) db = ceilingDb - toDb(p);
    if (Math.abs(db) < 0.01) break;
    out = gain(out, db);
  }
  return out;
}

/** How far a recording is from phone loudness (positive = too loud), for the loudness check. */
export function loudnessOff(c: Clip, targetDb = PHONE_LOUDNESS_DB): number | null {
  const r = rms(c);
  return r ? Math.round((toDb(r) - targetDb) * 10) / 10 : null;
}

/** Fade in over the first `sec` seconds, or fade out over the last. */
export function fade(c: Clip, dir: "in" | "out", sec: number): Clip {
  const n = Math.min(c.data.length, Math.max(0, Math.round(sec * c.rate)));
  const out = c.data.slice();
  for (let i = 0; i < n; i++) {
    const k = i / n;
    if (dir === "in") out[i] *= k;
    else out[out.length - 1 - i] *= k;
  }
  return clip(c.rate, out);
}

/** Where the sound starts and ends (anything quieter than `threshold` counts as silence). */
export function soundBounds(c: Clip, threshold = 0.01): Sel | null {
  let a = -1;
  let b = -1;
  for (let i = 0; i < c.data.length; i++) if (Math.abs(c.data[i]) >= threshold) { a = i; break; }
  if (a < 0) return null;
  for (let i = c.data.length - 1; i >= 0; i--) if (Math.abs(c.data[i]) >= threshold) { b = i + 1; break; }
  return { from: a / c.rate, to: b / c.rate };
}

/** Auto-trim: silence removed at the start and end, keeping a small pad (default 0.05 s) so words are not clipped. */
export function trimSilence(c: Clip, threshold = 0.01, pad = 0.05): Clip {
  const b = soundBounds(c, threshold);
  if (!b) return silence(c.rate, 0);
  return copy(c, { from: Math.max(0, b.from - pad), to: Math.min(seconds(c), b.to + pad) });
}

/** Manual trim: keep only the selection. */
export const trimTo = (c: Clip, s: Sel) => copy(c, s);

/** The same sound at another sample rate (linear interpolation; for preview, joining and saving). */
export function resample(c: Clip, rate: number): Clip {
  if (rate === c.rate || !c.data.length) return clip(rate, c.rate === rate ? c.data.slice() : new Float32Array(0));
  const n = Math.max(1, Math.round((c.data.length * rate) / c.rate));
  const out = new Float32Array(n);
  const step = c.rate / rate;
  // a simple low-pass before going down, so a phone preview does not sound harsh
  const src = rate < c.rate ? lowPass(c.data, rate / 2 / c.rate) : c.data;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (src[j] ?? 0) * (1 - f) + (src[j + 1] ?? src[j] ?? 0) * f;
  }
  return clip(rate, out);
}

/** A gentle one-pole-per-pass low-pass; `cut` is the cutoff as a fraction of the sample rate. */
function lowPass(data: Float32Array, cut: number, passes = 2): Float32Array {
  const rc = 1 / (2 * Math.PI * Math.max(1e-4, cut));
  const alpha = 1 / (1 + rc);
  let out = data;
  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(out.length);
    let y = 0;
    for (let i = 0; i < out.length; i++) {
      y += alpha * (out[i] - y);
      next[i] = y;
    }
    out = next;
  }
  return out;
}

/** G.711 mu-law, the way a phone call carries sound. */
export function muLawEncode(v: number): number {
  const BIAS = 0x84;
  let s = Math.round(Math.max(-1, Math.min(1, v)) * 32635);
  const sign = s < 0 ? 0x80 : 0;
  if (s < 0) s = -s;
  s += BIAS;
  let exp = 7;
  for (let m = 0x4000; (s & m) === 0 && exp > 0; m >>= 1) exp--;
  const mant = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}
export function muLawDecode(u: number): number {
  const x = ~u & 0xff;
  const sign = x & 0x80;
  const exp = (x >> 4) & 0x07;
  const mant = x & 0x0f;
  const s = (((mant << 3) + 0x84) << exp) - 0x84;
  return (sign ? -s : s) / 32635;
}

/** Item 14: how a caller hears it: 8 kHz, through mu-law, the way Twilio plays a recording. */
export const PHONE_RATE = 8000;
export function phoneQuality(c: Clip): Clip {
  const low = resample(c, PHONE_RATE);
  const out = new Float32Array(low.data.length);
  for (let i = 0; i < out.length; i++) out[i] = muLawDecode(muLawEncode(low.data[i]));
  return clip(PHONE_RATE, out);
}

/**
 * Item 9: slower or faster without changing the pitch (WSOLA time stretch). `percent` 50 to 200 (100 = as is; 95 =
 * 5 percent slower). Steps of 1 percent.
 */
export const cleanSpeed = (p: unknown) => {
  const n = Math.round(Number(p));
  return Number.isFinite(n) ? Math.min(200, Math.max(50, n)) : 100;
};
export function speed(c: Clip, percent: number): Clip {
  const pct = cleanSpeed(percent);
  if (pct === 100 || c.data.length < 4) return clip(c.rate, c.data.slice());
  const rate = pct / 100;
  const win = Math.max(64, Math.round(c.rate * 0.03)); // 30 ms windows
  const hop = Math.round(win / 2); // output hop
  const seek = Math.round(c.rate * 0.012); // search 12 ms each way for the best match
  const outLen = Math.max(1, Math.round(c.data.length / rate));
  const out = new Float32Array(outLen + win);
  const norm = new Float32Array(outLen + win);
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));
  const src = c.data;
  let prev = 0; // where the last window was read from
  for (let o = 0; o < outLen; o += hop) {
    const ideal = Math.round(o * rate);
    let best = Math.min(Math.max(0, ideal), Math.max(0, src.length - win));
    if (o > 0) {
      // the read point that best continues the sound already written (cross-correlation)
      const want = prev + hop;
      let bestScore = -Infinity;
      const lo = Math.max(0, ideal - seek);
      const hi = Math.min(src.length - win, ideal + seek);
      for (let k = lo; k <= hi; k += 2) {
        let s = 0;
        for (let j = 0; j < hop; j += 4) s += (src[k + j] ?? 0) * (src[want + j] ?? 0);
        if (s > bestScore) {
          bestScore = s;
          best = k;
        }
      }
    }
    for (let j = 0; j < win && o + j < out.length; j++) {
      out[o + j] += (src[best + j] ?? 0) * hann[j];
      norm[o + j] += hann[j];
    }
    prev = best;
  }
  const res = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) res[i] = norm[i] > 1e-3 ? out[i] / norm[i] : out[i];
  return clip(c.rate, res);
}

/** Music under a voice (item 13). */
export type MusicMix = {
  /** music level under the voice, in dB (0 = as is; -18 is soft) */
  musicDb: number;
  /** extra dB taken off the music while the voice speaks (0 = no ducking) */
  duckDb: number;
  /** music before the voice starts, 0 to 5 s */
  leadIn: number;
  /** music after the voice ends, 0 to 5 s */
  tail: number;
  fadeIn: number;
  fadeOut: number;
  /** repeat the music to fit when it is shorter than the voice */
  loop: boolean;
};
export const MIX_PRESETS: Record<"soft" | "medium" | "holdLine", MusicMix> = {
  soft: { musicDb: -24, duckDb: 10, leadIn: 1, tail: 1, fadeIn: 1, fadeOut: 1.5, loop: true },
  medium: { musicDb: -18, duckDb: 8, leadIn: 1.5, tail: 1.5, fadeIn: 1, fadeOut: 1.5, loop: true },
  holdLine: { musicDb: -12, duckDb: 9, leadIn: 2, tail: 3, fadeIn: 0.5, fadeOut: 2, loop: true },
};
export const MIX_PRESET_LABELS = { soft: "Soft", medium: "Medium", holdLine: "Hold Line" } as const;

export function cleanMix(m: Partial<MusicMix>): MusicMix {
  const n = (v: unknown, lo: number, hi: number, d: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
  };
  return {
    musicDb: n(m.musicDb, -60, 0, -18),
    duckDb: n(m.duckDb, 0, 30, 8),
    leadIn: n(m.leadIn, 0, 5, 1),
    tail: n(m.tail, 0, 5, 1),
    fadeIn: n(m.fadeIn, 0, 5, 1),
    fadeOut: n(m.fadeOut, 0, 5, 1),
    loop: m.loop !== false,
  };
}

/** How much the voice is speaking around each sample (0 to 1), smoothed so the ducking moves gently. */
function voiceEnvelope(v: Float32Array, rate: number, threshold = 0.02): Float32Array {
  const env = new Float32Array(v.length);
  const attack = Math.exp(-1 / (rate * 0.05)); // 50 ms down
  const release = Math.exp(-1 / (rate * 0.4)); // 400 ms back up
  let e = 0;
  let hold = 0;
  for (let i = 0; i < v.length; i++) {
    if (Math.abs(v[i]) >= threshold) hold = Math.round(rate * 0.15); // stay ducked 150 ms through short gaps
    const target = hold-- > 0 ? 1 : 0;
    e = target > e ? attack * e + (1 - attack) * target : release * e + (1 - release) * target;
    env[i] = e;
  }
  return env;
}

/** Voice and music mixed: lead-in, the voice, then the tail; music faded, looped and ducked under the voice. */
export function mixMusic(voice: Clip, music: Clip, mix: Partial<MusicMix> = {}): Clip {
  const m = cleanMix(mix);
  const rate = voice.rate;
  const mus = music.rate === rate ? music : resample(music, rate);
  const lead = Math.round(m.leadIn * rate);
  const total = lead + voice.data.length + Math.round(m.tail * rate);
  const bed = new Float32Array(total);
  if (mus.data.length) for (let i = 0; i < total; i++) bed[i] = m.loop ? mus.data[i % mus.data.length] : (mus.data[i] ?? 0);
  const v = new Float32Array(total);
  v.set(voice.data, lead);
  const env = voiceEnvelope(v, rate);
  const base = fromDb(m.musicDb);
  const duck = fromDb(-m.duckDb);
  const fi = Math.round(m.fadeIn * rate);
  const fo = Math.round(m.fadeOut * rate);
  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    let g = base * (1 - env[i] * (1 - duck));
    if (fi && i < fi) g *= i / fi;
    if (fo && i >= total - fo) g *= (total - 1 - i) / fo;
    out[i] = Math.max(-1, Math.min(1, v[i] + bed[i] * g));
  }
  return clip(rate, out);
}

/** WAV (16-bit PCM, mono) from a clip: the file the phone line plays. */
export function encodeWav(c: Clip): Uint8Array {
  const n = c.data.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, c.rate, true);
  v.setUint32(28, c.rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, c.data[i])) * 32767), true);
  return new Uint8Array(buf);
}

/** A clip from a WAV file (PCM 8, 16, 24 or 32-bit, or 32-bit float; several channels are mixed to one). */
export function decodeWav(bytes: Uint8Array): Clip {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (bytes.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file.");
  let o = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  while (o + 8 <= bytes.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") fmt = { format: v.getUint16(o + 8, true), channels: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
    if (id === "data" && fmt) {
      const bytesPer = fmt.bits / 8;
      const frames = Math.floor(Math.min(size, bytes.byteLength - o - 8) / (bytesPer * fmt.channels));
      const out = new Float32Array(frames);
      for (let f = 0; f < frames; f++) {
        let sum = 0;
        for (let ch = 0; ch < fmt.channels; ch++) {
          const p = o + 8 + (f * fmt.channels + ch) * bytesPer;
          let s = 0;
          if (fmt.format === 3 && fmt.bits === 32) s = v.getFloat32(p, true);
          else if (fmt.bits === 16) s = v.getInt16(p, true) / 32768;
          else if (fmt.bits === 8) s = (v.getUint8(p) - 128) / 128;
          else if (fmt.bits === 24) s = ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608);
          else if (fmt.bits === 32) s = v.getInt32(p, true) / 2147483648;
          else if (fmt.format === 7 && fmt.bits === 8) s = muLawDecode(v.getUint8(p));
          sum += s;
        }
        out[f] = sum / fmt.channels;
      }
      return clip(fmt.rate, out);
    }
    o += 8 + size + (size % 2);
  }
  throw new Error("The WAV file has no sound data.");
}

/**
 * Unlimited undo and redo until saved (item 3). Holds the clip after each step with a short name of what changed
 * ("Cut 1.2 s", "Speed 95%"), which also becomes the version note when the file is saved (item 15, item 32).
 */
export class History<T = Clip> {
  private past: { value: T; what: string }[] = [];
  private future: { value: T; what: string }[] = [];
  constructor(private current: T, private readonly first = "Opened") {}
  get value() { return this.current; }
  do(next: T, what: string) {
    this.past.push({ value: this.current, what });
    this.current = next;
    this.future = [];
    return this.current;
  }
  undo() {
    const p = this.past.pop();
    if (!p) return this.current;
    this.future.push({ value: this.current, what: p.what });
    this.current = p.value;
    return this.current;
  }
  redo() {
    const f = this.future.pop();
    if (!f) return this.current;
    this.past.push({ value: this.current, what: f.what });
    this.current = f.value;
    return this.current;
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  /** Every step so far, oldest first, for the history list and the saved version's note. */
  get steps(): string[] { return [this.first, ...this.past.map((p) => p.what)]; }
  /** Go back to any earlier step (item 32): the steps after it can still be redone. */
  goTo(index: number) {
    while (this.past.length > Math.max(0, index)) this.undo();
    return this.current;
  }
}

/** Min and max of each column, for drawing the waveform at any zoom. */
export function waveformPeaks(c: Clip, columns: number, s?: Sel): { min: number; max: number }[] {
  const [a, b] = s ? range(c, s) : [0, c.data.length];
  const per = Math.max(1, (b - a) / Math.max(1, columns));
  const out: { min: number; max: number }[] = [];
  for (let col = 0; col < columns; col++) {
    const s0 = Math.floor(a + col * per);
    const s1 = Math.min(b, Math.floor(a + (col + 1) * per));
    let mn = 0;
    let mx = 0;
    for (let i = s0; i < Math.max(s1, s0 + 1) && i < b; i++) {
      const x = c.data[i];
      if (x < mn) mn = x;
      if (x > mx) mx = x;
    }
    out.push({ min: mn, max: mx });
  }
  return out;
}
