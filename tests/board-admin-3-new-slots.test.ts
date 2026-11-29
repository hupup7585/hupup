import { describe, expect, it, vi } from "vitest";

/* Board, Admin column item 3: the new phone slots show on Admin > Hotline prompts > Recording text list, and can be
   confirmed, uploaded and played like every slot. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { chooseRecording, recordingsByKey, saveRecordingChunk, startRecordingUpload } from "@/lib/prompt-recordings";
import { confirmSlot, findSlot, slotsWithStatus } from "@/lib/slot-status";

const NEW = ["card_not_confirmed", "delivery_charges", "shabbes_cutoff_part1", "shabbes_cutoff_part2", "clear_cart_confirm", "voicemail_off", "same_day_closed"];

describe("new phone slots in Admin", () => {
  it("each is on the Recording text list with its text", async () => {
    const list = await slotsWithStatus();
    for (const k of NEW) {
      const s = list.find((x) => x.key === k);
      expect(s, k).toBeDefined();
      expect(s!.text.trim().length, k).toBeGreaterThan(0);
      expect(await findSlot(k), k).not.toBeNull();
    }
  });
  it("each can be confirmed, uploaded (in pieces) and put on the line, and then plays", async () => {
    const wav = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(40)]); // an MP3 file start
    for (const k of NEW) {
      await expect(startRecordingUpload(k, "line.mp3", wav.length, null), k).rejects.toThrow(/not confirmed/); // only after Abraham confirms
      await confirmSlot(k, null);
      const r = await startRecordingUpload(k, "line.mp3", wav.length, null);
      await saveRecordingChunk(r.id, 0, wav, true, null);
      await chooseRecording(k, r.id, null);
      const rec = (await recordingsByKey()).get(k) ?? [];
      expect(rec.some((x) => x.id === r.id), k).toBe(true);
      const row = (await slotsWithStatus()).find((x) => x.key === k)!;
      expect(row.status, k).toBe("uploaded");
      expect(row.liveRecordingId, k).toBe(r.id);
    }
  });
});
