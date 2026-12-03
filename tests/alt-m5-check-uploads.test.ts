import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* M5 alternative (Owner options, Dec 3, 2026). Decision kept: after every upload Hark verifies it plays. Alternative:
   "Check each upload automatically", off by default: the app checks the file loads and has a sensible length, and the
   slot shows a warning if not. Files here are made in the test (a good one and a broken one); no network. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkAudio, mp3Seconds, wavSeconds } from "@/lib/audio-check";
import { saveRecordingChunk, startRecordingUpload } from "@/lib/prompt-recordings";
import { confirmSlot } from "@/lib/slot-status";
import { uploadWarnings } from "@/lib/upload-warnings";

/** A real WAV: 8 kHz, 16-bit mono, `sec` seconds of silence (cut short when `cut`). */
function wav(sec: number, cut = 0): Buffer {
  const data = Math.round(8000 * 2 * sec);
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0, "latin1"); b.writeUInt32LE(36 + data, 4); b.write("WAVE", 8, "latin1");
  b.write("fmt ", 12, "latin1"); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36, "latin1"); b.writeUInt32LE(data, 40);
  return cut ? b.subarray(0, b.length - cut) : b;
}
/** A real MP3 frame run: MPEG 1 layer III, 128 kbps, 44.1 kHz (417 bytes, 1152 samples each), after an ID3 tag. */
function mp3(frames: number): Buffer {
  const frame = Buffer.alloc(417);
  frame[0] = 0xff; frame[1] = 0xfb; frame[2] = 0x90; frame[3] = 0x00;
  const id3 = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);
  return Buffer.concat([id3, ...Array.from({ length: frames }, () => frame)]);
}
const BROKEN_MP3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.from("this is not audio at all, just text that was renamed to mp3".repeat(20))]);

async function upload(key: string, name: string, bytes: Buffer) {
  const r = await startRecordingUpload(key, name, bytes.length, null);
  return { id: r.id, ...(await saveRecordingChunk(r.id, 0, bytes, true, null)) };
}

describe("M5: check each upload automatically", () => {
  it("is off to start (today) and shown in Admin as a switch", () => {
    expect(SETTING_DEFAULTS.checkUploadsOn).toBe(false);
    expect(configDef("checkUploadsOn")!.mode).toBe("edit");
    expect(configDef("checkUploadsOn")!.type).toBe("bool");
  });

  it("reads the length of a good WAV and MP3, and refuses broken ones", () => {
    expect(wavSeconds(wav(1.5))).toBeCloseTo(1.5, 2);
    expect(wavSeconds(wav(1.5, 4000))).toBeNull(); // cut short
    expect(mp3Seconds(mp3(100))).toBeCloseTo((100 * 1152) / 44100, 3);
    expect(mp3Seconds(BROKEN_MP3)).toBeNull();
    expect(checkAudio(wav(1.5), "audio/wav")).toEqual({ ok: true, seconds: 1.5 });
    expect(checkAudio(wav(0.05), "audio/wav").ok).toBe(false);
    expect(checkAudio(BROKEN_MP3, "audio/mpeg").ok).toBe(false);
  });

  it("off: an upload is not checked and shows no warning (today)", async () => {
    await confirmSlot("main_menu", null);
    const r = await upload("main_menu", "broken.mp3", BROKEN_MP3);
    expect(r.complete).toBe(true);
    expect(r.warning).toBeUndefined();
    expect((await uploadWarnings([r.id])).size).toBe(0);
  });

  it("on: a good file passes, a broken file is kept and its slot gets a warning", async () => {
    await saveSetting("checkUploadsOn", true, null);
    clearSettingsCache();
    await confirmSlot("main_menu", null);
    const good = await upload("main_menu", "good.wav", wav(2));
    expect(good.complete).toBe(true);
    expect(good.warning).toBeUndefined();
    const goodMp3 = await upload("main_menu", "good.mp3", mp3(60));
    expect(goodMp3.warning).toBeUndefined();
    const bad = await upload("main_menu", "bad.mp3", BROKEN_MP3);
    expect(bad.complete).toBe(true); // kept, never deleted
    expect(bad.warning).toMatch(/could not be read/);
    const w = await uploadWarnings([good.id, goodMp3.id, bad.id]);
    expect([...w.keys()]).toEqual([bad.id]);
    await saveSetting("checkUploadsOn", false, null);
    clearSettingsCache();
  });

  it("the slot list shows the warning and the upload message says so", () => {
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/SlotRow.tsx", "utf8")).toContain("data-upload-warning");
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/page.tsx", "utf8")).toContain("uploadWarning={");
    expect(readFileSync("src/app/admin/(app)/phone/prompts/actions.ts", "utf8")).toContain("the automatic check found a problem");
  });
});
