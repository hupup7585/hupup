import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-22 (Dec 3, 2026): files past the retention years listed for review; never deleted; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { filesPastRetention, retentionYears } from "@/lib/books-retention";

describe("Books Spec P5-22: retention review", () => {
  it("off to start; years from 3 to 30 only", async () => {
    expect(await filesPastRetention("2026-12-03")).toBeNull();
    expect(retentionYears("2")).toBeNull();
    expect(retentionYears("7")).toBe(7);
    expect(retentionYears("31")).toBeNull();
  });
  it("lists files older than the years; nothing is deleted", async () => {
    await db.insert(schema.bookFiles).values([
      { name: "old.pdf", contentType: "application/pdf", sizeBytes: 2048, data: Buffer.from("x"), createdAt: new Date("2019-05-01T12:00:00Z") },
      { name: "new.pdf", contentType: "application/pdf", sizeBytes: 2048, data: Buffer.from("y"), createdAt: new Date("2024-05-01T12:00:00Z") },
    ] as never);
    await saveSetting("booksRetentionYears", "7");
    const r = (await filesPastRetention("2026-12-03"))!;
    expect(r.cutoff).toBe("2019-12-03");
    expect(r.rows.map((f) => f.name)).toEqual(["old.pdf"]);
    expect(await db.select({ id: schema.bookFiles.id }).from(schema.bookFiles)).toHaveLength(2);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/books-retention.ts", "utf8")).not.toMatch(/\.delete\(/);
  });
});
