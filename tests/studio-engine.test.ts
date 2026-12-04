import { describe, expect, it } from "vitest";
import {
  History, MIX_PRESETS, PHONE_RATE, clip, cleanGap, cleanSpeed, copy, cut, decodeWav, encodeWav, fade, gain, insert, insertSilence, join,
  loudnessOff, mixMusic, muLawDecode, muLawEncode, normalizeLoudness, normalizePeak, peak, phoneQuality, replace, resample, rms, seconds,
  silence, soundBounds, speed, split, trimSilence, waveformPeaks, type Clip,
} from "@/lib/studio/engine";

const R = 24000;
/** A test tone: `sec` seconds of a sine wave at `hz` and level `amp`. */
const tone = (sec: number, hz = 220, amp = 0.5, rate = R): Clip =>
  clip(rate, Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate)));
const close = (a: number, b: number, tol = 0.01) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

/** The main frequency of a clip by counting upward zero crossings. */
function pitch(c: Clip): number {
  let n = 0;
  for (let i = 1; i < c.data.length; i++) if (c.data[i - 1] < 0 && c.data[i] >= 0) n++;
  return n / seconds(c);
}

describe("Recording Studio engine: cut, split, join", () => {
  it("cut removes the selection and the rest closes up; the original is not changed", () => {
    const c = tone(3);
    const before = c.data.slice();
    const out = cut(c, { from: 1, to: 2 });
    close(seconds(out), 2);
    expect(c.data).toEqual(before);
    // the part after the cut follows straight on
    expect(out.data[R]).toBeCloseTo(c.data[2 * R], 6);
    // a backwards or overlong selection is clamped
    close(seconds(cut(c, { from: 5, to: 2 })), 2);
  });

  it("split makes clips that together are the whole recording", () => {
    const c = tone(3);
    const parts = split(c, [2, 1, 1, 0, 9]);
    expect(parts.map((p) => seconds(p))).toEqual([1, 1, 1]);
    expect(join(parts).data).toEqual(c.data);
  });

  it("join with a 0 s gap and with a 1.5 s gap", () => {
    const a = tone(1);
    const b = tone(0.5, 440);
    close(seconds(join([a, b], 0)), 1.5);
    const j = join([a, b], 1.5);
    close(seconds(j), 3);
    expect(peak(j, { from: 1.01, to: 2.49 })).toBe(0);
    // one gap per joint, and gaps are kept to 0-3 s in steps of 0.1
    close(seconds(join([a, b, a], [0.25, 9])), 1 + 0.3 + 0.5 + 3 + 1);
    expect([cleanGap(-1), cleanGap(1.54), cleanGap("x"), cleanGap(4)]).toEqual([0, 1.5, 0, 3]);
  });

  it("joins clips with different sample rates", () => {
    const j = join([tone(1), tone(1, 220, 0.5, 8000)], 0);
    expect(j.rate).toBe(R);
    close(seconds(j), 2);
  });

  it("copy, paste over a selection and insert, including across recordings", () => {
    const a = tone(2);
    const b = tone(1, 440);
    const piece = copy(b, { from: 0, to: 0.5 });
    close(seconds(insert(a, 1, piece)), 2.5);
    close(seconds(replace(a, { from: 0.5, to: 1.5 }, piece)), 1.5);
    const s = insertSilence(a, 1, 0.7);
    close(seconds(s), 2.7);
    expect(peak(s, { from: 1.01, to: 1.69 })).toBe(0);
  });
});

describe("Recording Studio engine: trim, levels, fades", () => {
  it("auto-trim takes off silence at the start and end, keeping a small pad", () => {
    const c = join([silence(R, 1), tone(1), silence(R, 2)]);
    const b = soundBounds(c)!;
    close(b.from, 1, 0.01);
    close(b.to, 2, 0.01);
    close(seconds(trimSilence(c)), 1.1, 0.02);
    expect(seconds(trimSilence(silence(R, 1)))).toBe(0);
  });

  it("normalize sets the loudest point to -1 dB", () => {
    const n = normalizePeak(tone(1, 220, 0.1));
    close(peak(n), 10 ** (-1 / 20), 0.002);
    expect(normalizePeak(silence(R, 1)).data.length).toBe(R);
  });

  it("raises or lowers only the selection, never past full scale", () => {
    const c = tone(2, 220, 0.5);
    const g = gain(c, -6, { from: 1, to: 2 });
    close(peak(g, { from: 0, to: 1 }), 0.5, 0.001);
    close(peak(g, { from: 1, to: 2 }), 0.25, 0.002);
    expect(peak(gain(c, 20))).toBeLessThanOrEqual(1);
  });

  it("fade in starts silent and fade out ends silent", () => {
    const c = clip(R, new Float32Array(R).fill(0.5));
    const fi = fade(c, "in", 0.5);
    expect(fi.data[0]).toBe(0);
    close(fi.data[R / 4], 0.25, 0.001);
    expect(fi.data[R - 1]).toBe(0.5);
    const fo = fade(c, "out", 0.5);
    expect(fo.data[R - 1]).toBe(0);
    expect(fo.data[0]).toBe(0.5);
  });

  it("phone loudness brings soft and loud recordings to the same level and checks it", () => {
    const soft = normalizeLoudness(tone(1, 220, 0.02));
    const loud = normalizeLoudness(tone(1, 220, 0.9));
    close(rms(soft), rms(loud), 0.002);
    expect(loudnessOff(soft)).toBeCloseTo(0, 0);
    expect(loudnessOff(tone(1, 220, 0.9))!).toBeGreaterThan(5);
    expect(loudnessOff(tone(1, 220, 0.01))!).toBeLessThan(-5);
    expect(loudnessOff(silence(R, 1))).toBeNull();
  });
});

describe("Recording Studio engine: speed without changing the pitch", () => {
  it("speed 95% makes it about 5% longer and keeps the pitch", () => {
    const c = tone(2, 200);
    const s = speed(c, 95);
    close(seconds(s), 2 / 0.95, 0.005);
    close(pitch(s), 200, 6);
    expect(s.data.length).toBeGreaterThan(c.data.length);
  });

  it("faster and in 1% steps; 100% is unchanged", () => {
    const c = tone(2, 200);
    close(seconds(speed(c, 110)), 2 / 1.1, 0.005);
    close(pitch(speed(c, 110)), 200, 6);
    expect(speed(c, 100).data).toEqual(c.data);
    expect([cleanSpeed(94.6), cleanSpeed(10), cleanSpeed(500), cleanSpeed("x")]).toEqual([95, 50, 200, 100]);
  });
});

describe("Recording Studio engine: phone-quality preview", () => {
  it("is 8 kHz through mu-law, keeps the length and drops high sounds", () => {
    const p = phoneQuality(tone(1, 300));
    expect(p.rate).toBe(PHONE_RATE);
    close(seconds(p), 1, 0.001);
    close(pitch(p), 300, 4);
    // 6 kHz cannot be carried on a phone line
    expect(peak(phoneQuality(tone(1, 6000)), { from: 0.1, to: 0.9 })).toBeLessThan(0.15);
  });

  it("mu-law round trip stays close", () => {
    for (const v of [-0.9, -0.3, -0.01, 0, 0.01, 0.3, 0.9]) close(muLawDecode(muLawEncode(v)), v, Math.max(0.002, Math.abs(v) * 0.04));
  });

  it("resample keeps the length", () => {
    close(seconds(resample(tone(1.5), 16000)), 1.5, 0.001);
  });
});

describe("Recording Studio engine: background music", () => {
  it("adds lead-in and tail, loops the music to fit, and ducks it under the voice", () => {
    const voice = join([tone(2, 220, 0.5)]);
    const music = tone(0.5, 330, 0.5);
    const m = mixMusic(voice, music, { musicDb: -12, duckDb: 12, leadIn: 2, tail: 1, fadeIn: 0, fadeOut: 0, loop: true });
    close(seconds(m), 5);
    // before the voice: music alone at -12 dB (0.5 * 0.25)
    close(peak(m, { from: 0.5, to: 1.5 }), 0.5 * 10 ** (-12 / 20), 0.01);
    // looped music is still there in the tail after the 0.5 s file ran out
    expect(peak(m, { from: 4.6, to: 4.95 })).toBeGreaterThan(0.05);
    // under the voice the music is much lower: the mix is close to the voice alone
    const under = copy(m, { from: 2.6, to: 3.6 });
    const voiceOnly = copy(voice, { from: 0.6, to: 1.6 });
    let diff = 0;
    for (let i = 0; i < under.data.length; i++) diff = Math.max(diff, Math.abs(under.data[i] - voiceOnly.data[i]));
    expect(diff).toBeLessThan(0.5 * 10 ** (-24 / 20) + 0.01);
  });

  it("without loop the music stops when the file ends; fades start and end silent", () => {
    const m = mixMusic(tone(1), tone(0.5, 330), { leadIn: 0, tail: 2, loop: false, fadeIn: 0.5, fadeOut: 0.5, duckDb: 0 });
    expect(peak(m, { from: 1.1, to: 3 })).toBe(0);
    const f = mixMusic(silence(R, 0.1), tone(3, 330), { leadIn: 2, tail: 1, fadeIn: 1, fadeOut: 1 });
    expect(Math.abs(f.data[0])).toBe(0);
    expect(Math.abs(f.data[f.data.length - 1])).toBeLessThan(0.001);
  });

  it("has the Soft, Medium and Hold Line presets, softest first", () => {
    expect(MIX_PRESETS.soft.musicDb).toBeLessThan(MIX_PRESETS.medium.musicDb);
    expect(MIX_PRESETS.medium.musicDb).toBeLessThan(MIX_PRESETS.holdLine.musicDb);
    for (const p of Object.values(MIX_PRESETS)) {
      expect(p.leadIn).toBeLessThanOrEqual(5);
      expect(p.tail).toBeLessThanOrEqual(5);
    }
  });
});

describe("Recording Studio engine: WAV files", () => {
  it("writes and reads back a 16-bit mono WAV", () => {
    const c = tone(0.5);
    const bytes = encodeWav(c);
    expect(bytes.byteLength).toBe(44 + c.data.length * 2);
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("RIFF");
    const back = decodeWav(bytes);
    expect(back.rate).toBe(R);
    expect(back.data.length).toBe(c.data.length);
    for (let i = 0; i < 2000; i += 97) close(back.data[i], c.data[i], 0.0002);
  });

  it("mixes stereo to mono and refuses what is not a WAV", () => {
    const n = 100;
    const buf = new ArrayBuffer(44 + n * 4);
    const v = new DataView(buf);
    const w = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 8000, true); v.setUint32(28, 32000, true);
    v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, 16384, true); v.setInt16(46 + i * 4, 0, true); }
    const c = decodeWav(new Uint8Array(buf));
    expect(c.rate).toBe(8000);
    close(c.data[5], 0.25, 0.001);
    expect(() => decodeWav(new Uint8Array(20))).toThrow("Not a WAV file.");
  });
});

describe("Recording Studio engine: undo and redo", () => {
  it("undoes and redoes 20 steps exactly", () => {
    const start = tone(3);
    const h = new History(start);
    const states: Clip[] = [start];
    for (let i = 0; i < 20; i++) {
      const next = i % 2 ? gain(h.value, -1) : cut(h.value, { from: 0, to: 0.05 });
      h.do(next, i % 2 ? "Softer 1 dB" : "Cut 0.05 s");
      states.push(next);
    }
    expect(h.steps).toHaveLength(21);
    for (let i = 19; i >= 0; i--) expect(h.undo()).toBe(states[i]);
    expect(h.canUndo).toBe(false);
    expect(h.undo()).toBe(start);
    for (let i = 1; i <= 20; i++) expect(h.redo()).toBe(states[i]);
    expect(h.canRedo).toBe(false);
    // a new edit after undo drops the redo steps
    h.undo();
    h.do(fade(h.value, "in", 0.1), "Fade in");
    expect(h.canRedo).toBe(false);
    // going back to an earlier step
    expect(h.goTo(3)).toBe(states[3]);
    expect(h.canRedo).toBe(true);
  });
});

describe("Recording Studio engine: waveform", () => {
  it("draws one min and max per column, at any zoom", () => {
    const w = waveformPeaks(tone(1, 50, 0.5), 100);
    expect(w).toHaveLength(100);
    expect(Math.max(...w.map((p) => p.max))).toBeCloseTo(0.5, 2);
    expect(waveformPeaks(tone(1), 10, { from: 0.2, to: 0.3 })).toHaveLength(10);
  });
});
