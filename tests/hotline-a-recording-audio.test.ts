import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 8: recordings were never checked before they played; a recording row marked
   finished but with no audio stored was played as silence. Now only recordings whose audio is really stored are used;
   otherwise the line falls back to the voice, as for no recording. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PROMPTS, loadPromptOverrides } from "@/lib/ivr/prompts";

async function recording(key: string, source: "upload" | "google", audio: boolean, wording: string | null = null) {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: key, source, fileName: `${key}.mp3`, contentType: "audio/mpeg", sizeBytes: audio ? 3 : 0, wording, complete: true }).returning();
  if (audio) await db.insert(schema.promptRecordingChunks).values({ recordingId: r.id, idx: 0, data: Buffer.from("mp3") });
  return r.id;
}

describe("Hotline A item 8: only recordings with audio are played", () => {
  it("an upload marked finished but with no audio stored is not used (the voice says the line); one with audio is", async () => {
    const empty = await recording("not_valid", "upload", false);
    const good = await recording("cart_empty", "upload", true);
    await db.insert(schema.voicePrompts).values([
      { key: "not_valid", recordingId: empty },
      { key: "cart_empty", recordingId: good },
    ] as never);
    const o = await loadPromptOverrides();
    expect(o.not_valid?.recordingId ?? null).toBeNull();
    expect(o.cart_empty?.recordingId).toBe(good);
  });
  it("a Google recording with no audio stored is never picked", async () => {
    const text = (PROMPTS as Record<string, { text: string }>).date_past.text;
    await recording("date_past", "google", false, text);
    const text2 = (PROMPTS as Record<string, { text: string }>).date_unclear.text;
    const ok = await recording("date_unclear", "google", true, text2);
    const o = await loadPromptOverrides();
    expect(o.date_past?.googleRecordingId ?? null).toBeNull();
    expect(o.date_unclear?.googleRecordingId).toBe(ok);
  });
});
