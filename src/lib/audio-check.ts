/**
 * M5 alternative (Owner options, Dec 3, 2026). The decision stays: after every upload, Hark listens and checks it plays.
 * The Owner switch "checkUploadsOn" (off by default) adds an automatic check right after each upload: the file must
 * read as a whole MP3 or WAV recording with a sensible length (at least a fifth of a second, at most 10 minutes). A file
 * that fails is kept (nothing is deleted) and its slot shows a warning on the Recording text list.
 * No paid service: the length is read from the file itself (WAV header, or the MP3 frames).
 */
export const MIN_SECONDS = 0.2;
export const MAX_SECONDS = 600;

export type AudioCheck = { ok: true; seconds: number } | { ok: false; message: string };

/** Seconds of a WAV file (from its fmt and data parts), or null when it can't be read. */
export function wavSeconds(b: Buffer): number | null {
  if (b.length < 12 || b.subarray(0, 4).toString("latin1") !== "RIFF" || b.subarray(8, 12).toString("latin1") !== "WAVE") return null;
  let pos = 12;
  let byteRate = 0;
  while (pos + 8 <= b.length) {
    const id = b.subarray(pos, pos + 4).toString("latin1");
    const size = b.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt " && body + 12 <= b.length) byteRate = b.readUInt32LE(body + 8);
    if (id === "data") {
      if (!byteRate) return null;
      const have = Math.min(size, b.length - body);
      if (have < size) return null; // cut short: part of the recording is missing
      return have / byteRate;
    }
    pos = body + size + (size % 2);
  }
  return null;
}

const BITRATES: Record<string, number[]> = {
  "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-3": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** One MP3 frame header at pos: its length in bytes and its seconds, or null. */
function frameAt(b: Buffer, pos: number): { len: number; sec: number } | null {
  if (pos + 4 > b.length || b[pos] !== 0xff || (b[pos + 1] & 0xe0) !== 0xe0) return null;
  const ver = (b[pos + 1] >> 3) & 3; // 3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5
  const layerBits = (b[pos + 1] >> 1) & 3; // 3 = layer I, 2 = layer II, 1 = layer III
  if (ver === 1 || layerBits === 0) return null;
  const layer = 4 - layerBits;
  const bi = b[pos + 2] >> 4;
  const si = (b[pos + 2] >> 2) & 3;
  if (bi === 0 || bi === 15 || si === 3) return null;
  const kbps = BITRATES[`${ver === 3 ? 1 : 2}-${layer}`][bi];
  const rate = RATES[ver][si];
  const pad = (b[pos + 2] >> 1) & 1;
  const samples = layer === 1 ? 384 : layer === 3 && ver !== 3 ? 576 : 1152;
  const len = layer === 1 ? (Math.floor((12 * kbps * 1000) / rate) + pad) * 4 : Math.floor(((samples / 8) * kbps * 1000) / rate) + pad;
  return len > 4 ? { len, sec: samples / rate } : null;
}

/** Seconds of an MP3 file (sum of its frames), or null when no run of whole frames is found. */
export function mp3Seconds(b: Buffer): number | null {
  let pos = 0;
  if (b.length >= 10 && b.subarray(0, 3).toString("latin1") === "ID3") {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    pos = 10 + size + (b[5] & 0x10 ? 10 : 0);
  }
  let sec = 0;
  let frames = 0;
  let junk = 0;
  while (pos < b.length) {
    const f = frameAt(b, pos);
    if (f && pos + f.len <= b.length) {
      sec += f.sec;
      frames++;
      pos += f.len;
    } else if (f && frames > 0) {
      break; // a last frame cut short at the very end is common and harmless
    } else {
      pos++;
      if (++junk > 64 * 1024) break;
    }
  }
  return frames >= 2 ? sec : null;
}

/** The check run right after an upload (only while the Owner's switch is on). */
export function checkAudio(bytes: Buffer, contentType: string): AudioCheck {
  const sec = contentType === "audio/wav" ? wavSeconds(bytes) : mp3Seconds(bytes);
  if (sec === null) return { ok: false, message: "The file could not be read as a whole recording (it may be cut short or not really audio). Listen to it and upload it again." };
  if (sec < MIN_SECONDS) return { ok: false, message: `The recording is too short (${sec.toFixed(2)} seconds). Listen to it and upload it again.` };
  if (sec > MAX_SECONDS) return { ok: false, message: `The recording is longer than 10 minutes (${Math.round(sec)} seconds). Check it is the right file.` };
  return { ok: true, seconds: Math.round(sec * 100) / 100 };
}

export const UPLOAD_CHECK_FAILED = "recording.upload_check_failed";
export const UPLOAD_CHECK_PASSED = "recording.upload_check_passed";
