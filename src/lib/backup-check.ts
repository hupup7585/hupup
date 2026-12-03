/**
 * Phase 1 item O24 (Website-First p2 rule 6 "backups and documented restore procedures", p9 §14 "documented restore
 * test", p10 test 13 "Backups can be restored to a test environment"; Complete Rental System p16 "test restoration",
 * p17 test 22). Right after each backup is made, with the switch "backupCheckOn" on (off by default, as today), the
 * file is read back: it must open, and every table must have exactly the rows that were written. A failure is put in
 * the error log (System Status, Problems) and the job shows it; nothing is sent or changed. The full restore into an
 * empty database is proven by tests/o24-backup-restore.test.ts and the guide docs/handover/backup-and-restore.md.
 */
import { gunzipSync } from "node:zlib";

export type CheckResult = { ok: boolean; tables: number; rows: number; problems: string[] };

export function checkBackupFile(gz: Buffer | Uint8Array, written: Record<string, { rows: number }>): CheckResult {
  const problems: string[] = [];
  let parsed: { tables?: Record<string, unknown[]> };
  try {
    parsed = JSON.parse(gunzipSync(Buffer.from(gz)).toString("utf8"));
  } catch (e) {
    return { ok: false, tables: 0, rows: 0, problems: [`The backup file could not be opened: ${(e as Error).message}`] };
  }
  const tables = parsed.tables ?? {};
  let rows = 0;
  for (const [t, size] of Object.entries(written)) {
    const got = Array.isArray(tables[t]) ? tables[t].length : -1;
    if (got < 0) problems.push(`${t}: missing from the file`);
    else if (got !== size.rows) problems.push(`${t}: ${got} rows in the file, ${size.rows} written`);
    rows += Math.max(got, 0);
  }
  for (const t of Object.keys(tables)) if (!(t in written)) problems.push(`${t}: in the file but not written`);
  return { ok: problems.length === 0, tables: Object.keys(tables).length, rows, problems };
}

/** After a backup is made: check it when the switch is on. Never throws. */
export async function checkAfterBackup(gz: Buffer | Uint8Array, written: Record<string, { rows: number }>): Promise<CheckResult | null> {
  try {
    const { getSettings } = await import("@/lib/settings");
    if ((await getSettings()).backupCheckOn !== true) return null;
    const r = checkBackupFile(gz, written);
    if (!r.ok) await (await import("@/lib/error-log")).logProblem("Backup check: the backup file does not match the database", new Error(r.problems.slice(0, 5).join("; ")));
    return r;
  } catch {
    return null;
  }
}
