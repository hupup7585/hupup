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
  it("Admin deep audit Dec 4: a crafted file id or piece number is refused before the database or R2", async () => {
    const [f] = await db.insert(schema.inboxFiles).values({ fileName: "small.pdf", contentType: "application/pdf", sizeBytes: 3, inR2: false }).returning();
    for (const [id, idx] of [[Number.NaN, 0], [-1, 0], [1.5, 0], [2147483648, 0], [f.id, Number.NaN], [f.id, -1], [f.id, 0.5], [999999, 0]]) {
      await expect(saveReplyFileChunk(id, idx, Buffer.from("abc"), true)).rejects.toThrow("That piece of the file didn't arrive.");
    }
    expect(await saveReplyFileChunk(f.id, 0, Buffer.from("abc"), true)).toBe(true);
  });
});
