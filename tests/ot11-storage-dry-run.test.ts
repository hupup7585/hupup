import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* OT-11 (deep check, Dec 3, 2026): storage clean-up is a dry-run list only; nothing is deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PHOTO_REPLACED_ACTION, logReplacedPhoto, oldPhotoList, rawCopyList } from "@/lib/storage-cleanup";

const DAY = 86_400_000;
const now = new Date("2026-12-03T12:00:00Z");

describe("storage clean-up dry run", () => {
  it("lists replaced photos older than 30 days that nothing uses; a photo still in use is never listed", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Balloons", ivrDigit: 1, sortOrder: 1, active: true, imageUrl: "/api/catalog-photo/catalog/categories/1-b.jpg" }).returning();
    await logReplacedPhoto("/api/catalog-photo/catalog/categories/1-a.jpg", `categories:${c.id}`);
    await logReplacedPhoto("/api/catalog-photo/catalog/categories/1-b.jpg", `categories:${c.id}`); // still in use
    await logReplacedPhoto("https://elsewhere.example/x.jpg", "products:1"); // not ours: never logged
    await db.update(schema.auditLog).set({ createdAt: new Date(now.getTime() - 40 * DAY) });
    await logReplacedPhoto("/api/catalog-photo/catalog/products/2-new.jpg", "products:2"); // too recent
    const list = await oldPhotoList(30, now);
    expect(list.map((p) => p.url)).toEqual(["/api/catalog-photo/catalog/categories/1-a.jpg"]);
    expect((await db.select().from(schema.auditLog)).filter((r) => r.action === PHOTO_REPLACED_ACTION)).toHaveLength(3);
  });
  it("counts raw copies of filed emails older than 90 days, and deletes nothing", async () => {
    await db.insert(schema.inboxRaw).values([{ uploadId: "u1", parts: 1, emailId: 5, createdAt: new Date(now.getTime() - 100 * DAY) }, { uploadId: "u2", parts: 1, emailId: 6, createdAt: new Date(now.getTime() - 10 * DAY) }, { uploadId: "u3", parts: 1, emailId: null, createdAt: new Date(now.getTime() - 100 * DAY) }]);
    await db.insert(schema.inboxRawChunks).values([{ uploadId: "u1", idx: 0, data: Buffer.alloc(1000) }, { uploadId: "u2", idx: 0, data: Buffer.alloc(50) }]);
    expect(await rawCopyList(90, now)).toEqual({ count: 1, bytes: 1000 });
    expect(await db.select().from(schema.inboxRawChunks)).toHaveLength(2);
  });
  it("the clean-up code has no delete in it", () => {
    const src = readFileSync("src/lib/storage-cleanup.ts", "utf8");
    expect(src).not.toMatch(/\.delete\(|r2Delete|DELETE FROM/i);
  });
});
