import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00, Z30: every phone step read every Google-voice recording ever made. Now only the newest one of
 * each line's each wording is read; the line still plays the newest recording of its current wording, and an older
 * wording's recording never plays. In-memory DB, the real loadPromptOverrides. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PROMPTS, loadPromptOverrides } from "@/lib/ivr/prompts";

const rec = async (key: string, wording: string, at: string) =>
  (await db.insert(schema.promptRecordings).values({ promptKey: key, source: "google", fileName: "g.mp3", contentType: "audio/mpeg", sizeBytes: 10, wording, complete: true, createdAt: new Date(at) }).returning())[0].id;

describe("Z30: Google voice recordings", () => {
  it("the newest recording of the line's current wording plays; older versions and old wordings never do", async () => {
    const text = PROMPTS.not_valid.text;
    await rec("not_valid", text, "2026-11-20T10:00:00Z");
    await rec("not_valid", "an old wording", "2026-11-25T10:00:00Z");
    const newest = await rec("not_valid", text, "2026-11-28T10:00:00Z");
    await rec("not_valid", text + " (draft)", "2026-11-29T10:00:00Z");
    const o = await loadPromptOverrides();
    expect(o.not_valid?.googleRecordingId).toBe(newest);
  });
  it("a line without a Google recording has none", async () => {
    const o = await loadPromptOverrides();
    expect(o.went_wrong?.googleRecordingId).toBeUndefined();
  });
});
