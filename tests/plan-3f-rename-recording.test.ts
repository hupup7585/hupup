import { describe, expect, it, vi } from "vitest";

/* New plan 3F item 5 (Abraham, Nov 21 and Dec 2, 2026): rename a recording file; the same audio, a new name. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireOwner: async () => ({ userId: 1, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { renameRecordingAction } from "@/app/admin/(app)/phone/prompts/actions";

describe("Rename a recording file", () => {
  it("keeps the audio and its file type, changes only the name, and logs it", async () => {
    const [r] = await db.insert(schema.promptRecordings).values({ promptKey: "book_back", source: "upload", fileName: "take 3 final.mp3", contentType: "audio/mpeg", sizeBytes: 1000, complete: true }).returning();
    expect(await renameRecordingAction(r.id, "Go back line")).toEqual({ ok: true, message: "Saved" });
    const [after] = await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, r.id));
    expect(after.fileName).toBe("Go back line.mp3");
    expect(after.sizeBytes).toBe(1000);
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "voice_prompt.recording_renamed"));
    expect(logs).toHaveLength(1);
    expect(await renameRecordingAction(r.id, "a/b.wav")).toEqual({ ok: true, message: "Saved" });
    expect((await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, r.id)))[0].fileName).toBe("a b.mp3");
    expect((await renameRecordingAction(r.id, "   ")).ok).toBe(false);
    expect((await renameRecordingAction(999999, "x")).ok).toBe(false);
  });
});
