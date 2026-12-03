import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-15 / O-16 (deep check, Dec 2, 2026): backups read a page at a time, the files backed up too (switch, off), backups
   locked with a password (switch, off), and kept in storage for N weeks (blank = email only, today). */
const h = vi.hoisted(() => ({ store: new Map<string, Buffer>() }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({
  R2_STOP_BYTES: 9 * 1024 ** 3,
  r2Ready: () => true,
  r2Used: async () => 0,
  r2Put: async (k: string, d: Uint8Array) => void h.store.set(k, Buffer.from(d)),
  r2Delete: async (k: string) => void h.store.delete(k),
  r2Get: async (k: string) => (h.store.has(k) ? new Response(new Uint8Array(h.store.get(k)!)) : new Response("no", { status: 404 })),
}));

import { gunzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { buildBackup, buildFilesBackup, isLocked, lockBackup, openBackup, restoreBackup, restoreFiles, sizeReport } from "@/lib/backup";
import { checkKeepWeeks, storeBackup, storedBackups } from "@/lib/backup-store";

beforeEach(() => h.store.clear());

describe("backups", () => {
  it("defaults are today: email only, files not backed up, not locked", () => {
    expect([SETTING_DEFAULTS.backupKeepWeeks, SETTING_DEFAULTS.backupFilesOn, SETTING_DEFAULTS.backupLockOn]).toEqual(["", false, false]);
    expect(checkKeepWeeks("")).toBe(null);
    expect(checkKeepWeeks("0")).not.toBe(null);
  });
  it("reads big tables a page at a time: every row once", async () => {
    await db.execute(sql`INSERT INTO customers (phone, name) SELECT '+1845' || lpad(g::text, 7, '0'), 'C' || g FROM generate_series(1, 2500) g`);
    const b = await buildBackup();
    const parsed = JSON.parse(gunzipSync(b.gz).toString("utf8")) as { tables: Record<string, { id: number }[]> };
    const ids = parsed.tables.customers.map((c) => c.id);
    expect(ids.length).toBe(2500);
    expect(new Set(ids).size).toBe(2500);
    expect(b.sizes.customers.rows).toBe(2500);
  });
  it("the files backup has the files; restoreFiles puts them back", async () => {
    const [f] = await db.insert(schema.catalogFiles).values({ fileName: "cat.pdf", sizeBytes: 18 }).returning();
    await db.insert(schema.catalogFileChunks).values([{ fileId: f.id, idx: 0, data: Buffer.from("PDF-BYTES") }, { fileId: f.id, idx: 1, data: Buffer.from("MORE-BYTES") }]);
    const main = JSON.parse(gunzipSync((await buildBackup()).gz).toString("utf8")) as { tables: Record<string, Record<string, unknown>[]> };
    expect(main.tables.catalog_file_chunks[0].data).toBe("(file content left out)");
    const files = await buildFilesBackup();
    expect(sizeReport(files.sizes)).toMatch(/catalog_file_chunks: 2 rows/);
    await db.execute(sql`UPDATE catalog_file_chunks SET data = '\\x00'::bytea`);
    const r = await restoreFiles(files.gz);
    expect(r.catalog_file_chunks.updated).toBe(2);
    const back = await db.select().from(schema.catalogFileChunks).orderBy(schema.catalogFileChunks.idx);
    expect(back.map((x) => Buffer.from(x.data).toString())).toEqual(["PDF-BYTES", "MORE-BYTES"]);
  });
  it("a locked backup opens only with its password, and restore needs it", async () => {
    const b = await buildBackup();
    const locked = await lockBackup(b.gz, "a-long-backup-password");
    expect(isLocked(locked)).toBe(true);
    expect(locked.includes(Buffer.from("Hup Up Attractions"))).toBe(false);
    expect((await openBackup(locked, "a-long-backup-password")).equals(b.gz)).toBe(true);
    await expect(openBackup(locked, "wrong-password-here")).rejects.toThrow(/does not open/);
    await expect(restoreBackup(locked, db, "wrong-password-here")).rejects.toThrow(/does not open/);
  });
  it("storage keeps only the last N weeks of each kind", async () => {
    for (const d of ["2026-11-08", "2026-11-15", "2026-11-22"]) await storeBackup(`hupup-backup-${d}.json.gz`, "data", Buffer.from(d), 2, new Date(`${d}T12:00:00Z`));
    await storeBackup("hupup-files-2026-11-22.json.gz", "files", Buffer.from("f"), 2, new Date("2026-11-22T12:00:00Z"));
    const list = await storedBackups();
    expect(list.map((x) => x.name).sort()).toEqual(["hupup-backup-2026-11-15.json.gz", "hupup-backup-2026-11-22.json.gz", "hupup-files-2026-11-22.json.gz"]);
    expect(h.store.has("backups/hupup-backup-2026-11-08.json.gz")).toBe(false);
    await expect(storeBackup("../evil", "data", Buffer.from("x"), 2)).rejects.toThrow();
  });
});
