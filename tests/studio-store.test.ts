import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Recording Studio storage (Abraham, Dec 4, 2026; switch recordingStudio, Off). Files are made in the test; no network. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { confirmSlot, slotsWithStatus } from "@/lib/slot-status";
import { clip, encodeWav, decodeWav, seconds } from "@/lib/studio/engine";
import {
  DELETE_FIRST, DELETE_SECOND, NOT_PUCK_WARNING, approveClipText, cleanProjectData, deleteStudioFile, filesNotInSlot, getProject, listStudioFiles,
  restoreVersion, saveProject, saveStudioFile, saveToSlot, studioAudioKind, studioFileBytes, studioOn, useThisOne, versionHistory,
} from "@/lib/studio/store";
import { LIST_CSV_HEADER, filterList, fullRecordingList, listCsvRows, rowStatus } from "@/lib/studio/full-list";

const KEY = "main_menu";
const tone = (sec: number, amp = 0.4) => encodeWav(clip(8000, Float32Array.from({ length: Math.round(sec * 8000) }, (_, i) => amp * Math.sin(i / 3))));
const playing = async (key: string) => (await slotsWithStatus()).find((s) => s.key === key)!;

describe("Recording Studio: the switch", () => {
  it("is Off to start, shown in Admin, with an explanation", () => {
    expect(SETTING_DEFAULTS.recordingStudio).toBe(false);
    expect(studioOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(studioOn({ recordingStudio: true })).toBe(true);
    expect(configDef("recordingStudio")!.type).toBe("bool");
    expect((CONFIG_EXPLANATIONS as Record<string, { what: string }>).recordingStudio.what).toMatch(/Use This One/);
  });

  it("adds new empty tables only", () => {
    const sql = readFileSync("drizzle/0198_recording_studio.sql", "utf8");
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|ALTER)\b/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS "studio_files"/);
  });
});

describe("Recording Studio: files and versions", () => {
  it("knows WAV, MP3 and M4A", () => {
    expect(studioAudioKind(tone(0.1))).toBe("audio/wav");
    expect(studioAudioKind(Uint8Array.from([0x49, 0x44, 0x33, 3, 0]))).toBe("audio/mpeg");
    expect(studioAudioKind(Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]))).toBe("audio/mp4");
    expect(studioAudioKind(new TextEncoder().encode("hello there friend"))).toBeNull();
  });

  it("saves a new file in pieces and reads back the same sound; refuses what is not audio or too big", async () => {
    const bytes = tone(1);
    const f = await saveStudioFile({ name: "Main menu: try 1", source: "studio", seconds: 1, note: "Cut 0.2 s" }, bytes, 1);
    expect(f.complete).toBe(true);
    expect(f.contentType).toBe("audio/wav");
    expect(f.name).toBe("Main menu try 1");
    const back = decodeWav(new Uint8Array((await studioFileBytes(f.id))!));
    expect(seconds(back)).toBeCloseTo(1, 3);
    await expect(saveStudioFile({ name: "x", source: "studio" }, new TextEncoder().encode("not a sound file at all"), 1)).rejects.toThrow("isn't a WAV, MP3 or M4A");
    await expect(saveStudioFile({ name: "x", source: "studio" }, new Uint8Array(11 * 1024 * 1024), 1)).rejects.toThrow("under 10 MB");
  });

  it("every edit is a new version; restoring an older version makes a new file and changes nothing", async () => {
    const v1 = await saveStudioFile({ name: "Hold message", source: "upload" }, tone(2), 1);
    const v2 = await saveStudioFile({ name: "Hold message", source: "studio", parentId: v1.id, note: "Cut 0.5 s" }, tone(1.5), 1);
    const v3 = await saveStudioFile({ name: "Hold message", source: "studio", parentId: v2.id, note: "Speed 95%" }, tone(1.58), 1);
    const hist = await versionHistory(v3.id);
    expect(hist.map((h) => h.id)).toEqual([v1.id, v2.id, v3.id]);
    expect(hist.map((h) => h.note)).toEqual([null, "Cut 0.5 s", "Speed 95%"]);
    const v1Bytes = await studioFileBytes(v1.id);
    const r = await restoreVersion(v1.id, 1);
    expect(r.id).not.toBe(v1.id);
    expect(r.parentId).toBe(v1.id);
    expect(r.note).toMatch(/^Restored the version of /);
    expect(await studioFileBytes(r.id)).toEqual(v1Bytes);
    // the originals are untouched
    expect(await studioFileBytes(v1.id)).toEqual(v1Bytes);
    expect((await versionHistory(v1.id)).map((h) => h.id)).toEqual([v1.id, v2.id, v3.id, r.id]);
  });
});

describe("Recording Studio: Save to Slot and Use This One", () => {
  it("refuses a line whose words are not confirmed", async () => {
    const f = await saveStudioFile({ name: "Early", source: "studio" }, tone(1), 1);
    await expect(saveToSlot(f.id, KEY, 1)).rejects.toThrow("has not confirmed this exact text");
    await expect(saveToSlot(f.id, "no_such_slot", 1)).rejects.toThrow("doesn't exist");
  });

  it("goes in as Uploaded and waiting, does not go live; Use This One makes it live", async () => {
    await confirmSlot(KEY, null);
    const before = await playing(KEY);
    const f = await saveStudioFile({ name: "Main menu new", source: "studio", voice: "Google.en-US-Chirp3-HD-Puck", speedPercent: 95, seconds: 1 }, tone(1), 1);
    const { recordingId } = await saveToSlot(f.id, KEY, 1);
    const s = await playing(KEY);
    expect(s.status).toBe("uploaded");
    expect(s.playing).toBe(before.playing);
    expect(s.liveRecordingId).toBe(before.liveRecordingId);
    const [rec] = await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, recordingId));
    expect(rec).toMatchObject({ promptKey: KEY, source: "upload", complete: true, contentType: "audio/wav" });
    const row = (await fullRecordingList()).find((r) => r.key === KEY)!;
    expect(row.status).toBe(before.playing ? "live" : "waiting");
    expect(row.waiting.map((w) => w.id)).toContain(recordingId);

    await useThisOne(KEY, recordingId, 1);
    const after = await playing(KEY);
    expect(after.playing).toBe(true);
    expect(after.liveRecordingId).toBe(recordingId);
    const live = (await fullRecordingList()).find((r) => r.key === KEY)!;
    expect(live).toMatchObject({ status: "live", liveId: recordingId, speed: 95, voice: "Puck", seconds: 1 });
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, KEY));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["studio.saved_to_slot", "voice_prompt.recording_used"]));
  });

  it("a clip in another voice needs the 'Hotline lines are Puck' confirm", async () => {
    const f = await saveStudioFile({ name: "Other voice", source: "tts", voice: "Google.en-US-Chirp3-HD-Charon" }, tone(1), 1);
    await expect(saveToSlot(f.id, KEY, 1)).rejects.toThrow(NOT_PUCK_WARNING);
    await expect(saveToSlot(f.id, KEY, 1, { notPuckOk: true })).resolves.toHaveProperty("recordingId");
  });

  it("Make from Text words stay a draft: a draft goes into a slot only with the line's confirmed words", async () => {
    const wrong = await saveStudioFile({ name: "Draft", source: "tts", voice: "Puck", text: "Some new words Abraham has not seen." }, tone(1), 1);
    expect(wrong.textStatus).toBe("draft");
    await expect(saveToSlot(wrong.id, KEY, 1)).rejects.toThrow("still a draft");
    await approveClipText(wrong.id, null);
    await expect(saveToSlot(wrong.id, KEY, 1)).resolves.toHaveProperty("recordingId");
  });
});

describe("Recording Studio: delete asks twice and never deletes a live file", () => {
  it("is blocked for a file a live line plays", async () => {
    const f = await saveStudioFile({ name: "Live one", source: "studio" }, tone(1), 1);
    const { recordingId } = await saveToSlot(f.id, KEY, 1);
    await useThisOne(KEY, recordingId, 1);
    await expect(deleteStudioFile(f.id, 1, 2)).rejects.toThrow("live on the phone line (main_menu)");
    expect((await listStudioFiles()).some((x) => x.id === f.id)).toBe(true);
  });

  it("asks twice, then only hides the file", async () => {
    const f = await saveStudioFile({ name: "Spare", source: "studio" }, tone(1), 1);
    expect(await deleteStudioFile(f.id, 1, 0)).toEqual({ ask: DELETE_FIRST });
    expect(await deleteStudioFile(f.id, 1, 1)).toEqual({ ask: DELETE_SECOND });
    expect((await listStudioFiles()).some((x) => x.id === f.id)).toBe(true);
    expect(await deleteStudioFile(f.id, 1, 2)).toEqual({ deleted: true });
    expect((await listStudioFiles()).some((x) => x.id === f.id)).toBe(false);
    expect(await studioFileBytes(f.id)).not.toBeNull(); // kept in the database
  });
});

describe("Recording Studio: folders, projects and the Full Recording List", () => {
  it("lists files not in a slot yet", async () => {
    const f = await saveStudioFile({ name: "Loose", source: "mic" }, tone(0.5), 1);
    const loose = await filesNotInSlot();
    expect(loose.some((x) => x.id === f.id)).toBe(true);
    expect(loose.every((x) => x.slots.length === 0)).toBe(true);
    const inSlot = (await listStudioFiles()).find((x) => x.name === "Main menu new")!;
    expect(inSlot.slots).toEqual([KEY]);
  });

  it("saves and reopens a project; cleans what is saved", async () => {
    const p = await saveProject("Main menu with music", { tracks: [{ name: "Voice", clips: [{ fileId: 1, start: 0 }, { fileId: 2, start: 2.5, gain: 99 }, { fileId: "x" }] }], gaps: [1.54, 7], markers: [{ at: 1, name: "Key 1" }], speed: 95 }, 1);
    const back = await getProject(p.id);
    expect(back!.data).toEqual({ tracks: [{ name: "Voice", clips: [{ fileId: 1, start: 0 }, { fileId: 2, start: 2.5, gain: 24 }] }], gaps: [1.5, 3], markers: [{ at: 1, name: "Key 1" }], speed: 95 });
    const again = await saveProject("Renamed", { tracks: [] }, 1, p.id);
    expect(again.id).toBe(p.id);
    expect(cleanProjectData(null)).toEqual({ tracks: [] });
    expect(await getProject(-1)).toBeNull();
  });

  it("gives every slot a status, filters, and a CSV for Google Sheets", async () => {
    const rows = await fullRecordingList();
    expect(rows.length).toBeGreaterThan(1000);
    expect(new Set(rows.map((r) => r.status))).toContain("none");
    expect(filterList(rows, { q: "main_menu" }).map((r) => r.key)).toContain(KEY);
    expect(filterList(rows, { status: "live" }).every((r) => r.status === "live")).toBe(true);
    expect(filterList(rows, { kind: "letter" }).every((r) => r.kind === "letter")).toBe(true);
    const csv = listCsvRows(filterList(rows, { q: KEY }));
    expect(csv[0]).toHaveLength(LIST_CSV_HEADER.length);
    expect(csv.find((c) => c[0] === KEY)![5]).toBe("Live");
    expect([rowStatus(true, 0, 0), rowStatus(false, 2, 0), rowStatus(false, 0, 1), rowStatus(false, 0, 0)]).toEqual(["live", "waiting", "tts", "none"]);
  });
});
