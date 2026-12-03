import { describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";

/* O24 (Website-First p10 test 13 "Backups can be restored to a test environment"; Complete Rental System p17 test 22):
 * a backup made from the database restores into an EMPTY database with every row, and the after-backup check catches a
 * file that does not match. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { buildBackup, restoreBackup } from "@/lib/backup";
import { checkAfterBackup, checkBackupFile } from "@/lib/backup-check";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

async function counts(exec: { execute: typeof db.execute }) {
  const ts = (await exec.execute(sql`select tablename as t from pg_tables where schemaname = 'public'`)).rows as { t: string }[];
  const out: Record<string, number> = {};
  for (const { t } of ts) out[t] = Number(((await exec.execute(sql.raw(`select count(*)::int as n from "${t}"`))).rows[0] as { n: number }).n);
  return out;
}

describe("O24 backups restore, and each backup can be checked", () => {
  it("a backup restores into an empty test database with every row", async () => {
    await db.insert(schema.customers).values([{ name: "Restore One", phone: "+18455550241" }, { name: "Restore Two", phone: "+18455550242" }]);
    await saveSetting("backupHowOften", "weekly");
    const b = await buildBackup(new Date("2026-12-06T09:00:00Z"));
    const { createMemoryDb } = await import("./helpers/memory-db");
    const empty = await createMemoryDb();
    const r = await restoreBackup(b.gz, empty.db as never);
    expect(Object.values(r.skipped).filter((why) => !/already has/.test(why))).toEqual([]);
    const live = await counts(db);
    const restored = await counts(empty.db as never);
    // Finding (Dec 3, 2026, open question for Abraham): a new database gets starter rows from its migrations, and the
    // restore never overwrites, so these tables keep the starter rows instead of the backup's. Listed in the guide.
    const skippedAsFull = Object.keys(r.skipped);
    expect(skippedAsFull.sort()).toEqual(["app_settings", "audit_log", "book_categories", "categories", "paid_services", "products", "recording_slots", "staff_roles"]);
    for (const [t, size] of Object.entries(b.sizes)) if (!skippedAsFull.includes(t)) expect(restored[t], t).toBe(size.rows);
    expect(restored.customers).toBe(live.customers);
    expect(restored.customers).toBeGreaterThanOrEqual(2);
  }, 120_000);
  it("the check passes a good file, and catches a missing row, a missing table or a broken file", async () => {
    const b = await buildBackup(new Date("2026-12-06T09:00:00Z"));
    expect(checkBackupFile(b.gz, b.sizes)).toMatchObject({ ok: true, problems: [] });
    const short = { ...b.sizes, customers: { ...b.sizes.customers, rows: b.sizes.customers.rows + 1 } };
    expect(checkBackupFile(b.gz, short).problems).toEqual([`customers: ${b.sizes.customers.rows} rows in the file, ${b.sizes.customers.rows + 1} written`]);
    expect(checkBackupFile(gzipSync(Buffer.from('{"tables":{}}')), { customers: { rows: 1 } }).problems).toEqual(["customers: missing from the file"]);
    expect(checkBackupFile(Buffer.from("not a backup"), {}).ok).toBe(false);
  });
  it("off by default (as today); on: a bad file is logged as a problem", async () => {
    expect(SETTING_DEFAULTS.backupCheckOn).toBe(false);
    expect(configDef("backupCheckOn")).toMatchObject({ mode: "edit", type: "bool" });
    expect(await checkAfterBackup(Buffer.from("x"), { customers: { rows: 1 } })).toBe(null);
    await saveSetting("backupCheckOn", true);
    clearSettingsCache();
    expect((await checkAfterBackup(Buffer.from("x"), { customers: { rows: 1 } }))?.ok).toBe(false);
    const logged = await db.select().from(schema.errorLog);
    expect(logged.some((l) => /Backup check/.test(l.where))).toBe(true);
  });
});
