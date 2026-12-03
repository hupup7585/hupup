import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { isLocked, openBackup } from "@/lib/backup";

/*
 * O24 restore gap, the parts that do not wait for Abraham's answer. After a restore, tables that already had rows
 * (the starter rows from the migrations) are skipped. This compares them with the backup, by their key, inside the
 * database: rows only in the backup, rows only here, and rows that differ. Read-only. With addMissing (asked for by
 * hand, --add-missing) it also adds the backup's rows that are not here at all; it never overwrites or deletes a row.
 * Open question for Abraham (in the backup guide): a guarded "fresh" restore that replaces the starter rows.
 */
export type TableCompare = { table: string; key: string[]; onlyInBackup: number; onlyHere: number; different: number; added: number; note?: string };

const q = (n: string) => `"${n.replace(/"/g, "")}"`;
type Exec = { execute: typeof db.execute };

async function keyCols(exec: Exec, t: string): Promise<string[]> {
  const r = await exec.execute(sql`SELECT a.attname AS c FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = ${`public.${q(t)}`}::regclass AND i.indisprimary ORDER BY a.attnum`);
  return (r.rows as { c: string }[]).map((x) => x.c);
}

export async function compareWithBackup(gz: Uint8Array, tables: string[], opts: { exec?: Exec; password?: string; addMissing?: boolean } = {}): Promise<TableCompare[]> {
  const exec = opts.exec ?? db;
  const { gunzipSync } = await import("node:zlib");
  if (isLocked(gz)) gz = await openBackup(gz, opts.password ?? "");
  const parsed = JSON.parse(gunzipSync(Buffer.from(gz)).toString("utf8")) as { tables: Record<string, Record<string, unknown>[]> };
  const out: TableCompare[] = [];
  for (const t of tables) {
    const rows = parsed.tables[t];
    // audit Dec 3, 2026: a table that cannot be compared is reported, never left out without a word
    if (!rows) {
      out.push({ table: t, key: [], onlyInBackup: 0, onlyHere: 0, different: 0, added: 0, note: "not in the backup" });
      continue;
    }
    const key = await keyCols(exec, t);
    if (!key.length) {
      out.push({ table: t, key: [], onlyInBackup: 0, onlyHere: 0, different: 0, added: 0, note: "no key to match rows by; check it by hand" });
      continue;
    }
    const T = q(t);
    const on = key.map((k) => `x.${q(k)} = b.${q(k)}`).join(" AND ");
    const b = sql`(SELECT * FROM json_populate_recordset(NULL::${sql.raw(T)}, ${JSON.stringify(rows)}::json))`;
    const r = (await exec.execute(sql`SELECT
      (SELECT count(*)::int FROM ${b} b WHERE NOT EXISTS (SELECT 1 FROM ${sql.raw(T)} x WHERE ${sql.raw(on)})) AS only_backup,
      (SELECT count(*)::int FROM ${sql.raw(T)} x WHERE NOT EXISTS (SELECT 1 FROM ${b} b WHERE ${sql.raw(on)})) AS only_here,
      (SELECT count(*)::int FROM ${b} b JOIN ${sql.raw(T)} x ON ${sql.raw(on)} WHERE row_to_json(b)::jsonb <> row_to_json(x)::jsonb) AS different`)).rows[0] as { only_backup: number; only_here: number; different: number };
    let added = 0;
    if (opts.addMissing && r.only_backup > 0) {
      const ins = await exec.execute(sql`INSERT INTO ${sql.raw(T)} SELECT * FROM ${b} b WHERE NOT EXISTS (SELECT 1 FROM ${sql.raw(T)} x WHERE ${sql.raw(on)}) ON CONFLICT DO NOTHING RETURNING 1`);
      added = ins.rows.length;
      if (key.length === 1 && key[0] === "id") await exec.execute(sql.raw(`SELECT setval(pg_get_serial_sequence('${T}', 'id'), (SELECT max(id) FROM ${T}))`)).catch(() => null);
    }
    out.push({ table: t, key, onlyInBackup: Number(r.only_backup), onlyHere: Number(r.only_here), different: Number(r.different), added });
  }
  return out;
}
