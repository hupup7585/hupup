import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z25: a reply attachment over 18 MB (R2 pieces): a piece sent twice (a retry) counts once, so the
   file still completes. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Put: async () => undefined }));
import { db, schema } from "@/lib/db";
import { saveReplyFileChunk } from "@/lib/inbox";
describe("Z25: R2 piece retried", () => {
  it("pieces 0, 0 again, 1: complete", async () => {
    const [f] = await db.insert(schema.inboxFiles).values({ fileName: "big.mp4", contentType: "video/mp4", sizeBytes: 6, inR2: true }).returning();
    expect(await saveReplyFileChunk(f.id, 0, Buffer.from("abc"), false)).toBe(false);
    expect(await saveReplyFileChunk(f.id, 0, Buffer.from("abc"), false)).toBe(false); // retry
    expect(await saveReplyFileChunk(f.id, 1, Buffer.from("def"), true)).toBe(true);
  });
});
