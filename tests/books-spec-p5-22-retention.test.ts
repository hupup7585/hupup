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

describe("Books audit Dec 4: the retention cutoff is midnight New York time, summer time included", () => {
  it("a file from 12:30 AM on the cutoff day (summer) is not past the years; one from 11:30 PM the day before is", async () => {
    await db.insert(schema.bookFiles).values([
      { name: "summer-after-midnight.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("a"), createdAt: new Date("2020-07-01T04:30:00Z") },
      { name: "summer-before-midnight.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("b"), createdAt: new Date("2020-07-01T03:30:00Z") },
    ] as never);
    await saveSetting("booksRetentionYears", "7");
    const names = (await filesPastRetention("2027-07-01"))!.rows.map((f) => f.name);
    expect(names).toContain("summer-before-midnight.pdf");
    expect(names).not.toContain("summer-after-midnight.pdf");
  });
});

