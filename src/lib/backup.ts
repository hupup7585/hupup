import { todayISO } from "@/lib/dates";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Full backup of the business data (plan step 3, Abraham, Nov 15, 2026), free: a download in Admin > System status
 * any time, and a weekly copy by email to the Owner. Left out on purpose: keys, passwords, sign-in codes, sessions and
 * their hashes, and raw email pieces (the emails themselves are in). Card numbers are never stored anywhere.
 */
export const SKIP_TABLES = new Set(["api_keys", "api_keys_log", "api_keys_unlocks", "admin_sessions", "login_codes", "inbox_raw", "inbox_raw_chunks", "inbox_file_chunks", "__drizzle_migrations"]);
const SECRET_COLUMN = /(hash|token|secret|_enc$|password|pin$)/i;
export const SECRET_SETTING = /(hash|token|secret(?!ary)|password|pin$|pin_|_pin)/i;

/** A gzip written piece by piece (O-16): only the compressed bytes are held, never the whole backup as one string. */
async function gzipWriter() {
  const { createGzip } = await import("node:zlib");
  const z = createGzip();
  const out: Buffer[] = [];
  z.on("data", (c: Buffer) => out.push(c));
  const done = new Promise<void>((res, rej) => (z.on("end", res), z.on("error", rej)));
  return {
    write: async (s: string) => {
      if (!z.write(s)) await new Promise((r) => z.once("drain", r));
    },
    end: async () => (z.end(), await done, Buffer.concat(out)),
  };
}

const PAGE = 1000;
const tName = (t: string) => `"${t.replace(/"/g, "")}"`;

/** The primary key columns of a table, in order (empty when it has none). */
async function keyColumns(t: string): Promise<string[]> {
  const r = await db.execute(sql`SELECT a.attname AS c FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = ${`public.${tName(t)}`}::regclass AND i.indisprimary ORDER BY array_position(i.indkey::int2[], a.attnum)`);
  return r.rows.map((x) => String((x as { c: string }).c));
}

/**
 * O-16 (deep check, Dec 2, 2026): a table read a page at a time, in key order (a row added or removed during the backup
 * never makes another row be skipped or read twice). A table without a key is read in one go, as before.
 */
async function* tablePages(t: string): AsyncGenerator<Record<string, unknown>[]> {
  const keys = await keyColumns(t);
  if (!keys.length) {
    yield (await db.execute(sql.raw(`SELECT * FROM ${tName(t)}`))).rows as Record<string, unknown>[];
    return;
  }
  const cols = keys.map(tName).join(", ");
  let last: unknown[] | null = null;
  for (;;) {
    const after = last ? sql`WHERE (${sql.raw(cols)}) > (${sql.join(last.map((v) => sql`${v}`), sql`, `)})` : sql``;
    const rows = (await db.execute(sql`SELECT * FROM ${sql.raw(tName(t))} ${after} ORDER BY ${sql.raw(cols)} LIMIT ${PAGE}`)).rows as Record<string, unknown>[];
    if (rows.length) yield rows;
    if (rows.length < PAGE) return;
    const end = rows[rows.length - 1];
    last = keys.map((k) => end[k]);
  }
}

const isBytes = (v: unknown): v is Uint8Array => Buffer.isBuffer(v) || v instanceof Uint8Array;
const hexOf = (v: Uint8Array) => `\\x${Buffer.from(v).toString("hex")}`;

async function publicTables(): Promise<string[]> {
  return (await db.execute(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`)).rows.map((r) => String((r as { table_name: string }).table_name));
}

export type TableSize = { rows: number; fileBytes: number };

export async function buildBackup(now = new Date()) {
  const tables = await publicTables();
  const w = await gzipWriter();
  await w.write(`{"business":"Hup Up Attractions","madeAt":${JSON.stringify(now.toISOString())},"tables":{`);
  const sizes: Record<string, TableSize> = {};
  let first = true;
  for (const t of tables) {
    if (SKIP_TABLES.has(t)) continue;
    await w.write(`${first ? "" : ","}${JSON.stringify(t)}:[`);
    first = false;
    const size: TableSize = { rows: 0, fileBytes: 0 };
    for await (const page of tablePages(t)) {
      const parts = page.map((r) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) {
          if (isBytes(v)) size.fileBytes += v.byteLength;
          out[k] = SECRET_COLUMN.test(k) ? undefined : isBytes(v) ? "(file content left out)" : v;
        }
        // Deep check Nov 29 S33: a setting that holds a password, hash, token, secret or PIN (e.g. the API Keys page
        // password hash) is a secret too, though its column is just "value": left out like the secret columns
        // (Dec 4, 2026) the settings history keeps old values too: a secret setting's history is left out the same way
        if (t === "config_versions" && SECRET_SETTING.test(String(r.key ?? ""))) { out.value = undefined; out.previous = undefined; }
        if (t === "app_settings" && SECRET_SETTING.test(String(r.key ?? ""))) out.value = undefined;
        return JSON.stringify(out);
      });
      await w.write(`${size.rows ? "," : ""}${parts.join(",")}`);
      size.rows += page.length;
    }
    await w.write("]");
    sizes[t] = size;
  }
  await w.write("}}");
  const gz = await w.end();
  return { gz, tables: Object.keys(sizes).length, rows: Object.values(sizes).reduce((n, x) => n + x.rows, 0), sizes };
}

/**
 * O-15 (deep check, Dec 2, 2026): the files kept inside the database (receipts and certificates, catalog files, promo
 * pictures, inbox attachments) in a second backup, every row of each table that holds a file, files included. Raw
 * email pieces stay out, as in the main backup. Same format as the main backup, so restoreFiles puts the files back.
 */
export const FILES_SKIP = new Set(["inbox_raw", "inbox_raw_chunks", "api_keys", "api_keys_log", "api_keys_unlocks"]);
export async function buildFilesBackup(now = new Date()) {
  const withFiles = (await db.execute(sql`SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'bytea' ORDER BY table_name`)).rows.map((r) => String((r as { table_name: string }).table_name)).filter((t) => !FILES_SKIP.has(t));
  const w = await gzipWriter();
  await w.write(`{"business":"Hup Up Attractions","kind":"files","madeAt":${JSON.stringify(now.toISOString())},"tables":{`);
  const sizes: Record<string, TableSize> = {};
  for (const [i, t] of withFiles.entries()) {
    await w.write(`${i ? "," : ""}${JSON.stringify(t)}:[`);
    const size: TableSize = { rows: 0, fileBytes: 0 };
    for await (const page of tablePages(t)) {
      const parts = page.map((r) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) {
          if (isBytes(v)) size.fileBytes += v.byteLength;
          out[k] = SECRET_COLUMN.test(k) ? undefined : isBytes(v) ? hexOf(v) : v;
        }
        return JSON.stringify(out);
      });
      await w.write(`${size.rows ? "," : ""}${parts.join(",")}`);
      size.rows += page.length;
    }
    await w.write("]");
    sizes[t] = size;
  }
  await w.write("}}");
  const gz = await w.end();
  return { gz, tables: withFiles.length, rows: Object.values(sizes).reduce((n, x) => n + x.rows, 0), sizes };
}

/** Plain words for the size report: "book_files: 12 rows, 3.4 MB of files". */
export function sizeReport(sizes: Record<string, TableSize>): string {
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
  return Object.entries(sizes)
    .filter(([, x]) => x.fileBytes > 0)
    .map(([t, x]) => `${t}: ${x.rows} rows, ${mb(x.fileBytes)} of files`)
    .join("\n");
}

/**
 * O-16: a locked backup (AES-256-GCM, key made from the password with scrypt). The password is never in the backup:
 * it is the BACKUP_PASSWORD key (API Keys page). File layout: "HUPLOCK1", salt (16), iv (12), tag (16), data.
 */
const LOCK_MAGIC = Buffer.from("HUPLOCK1");
export const isLocked = (b: Uint8Array) => Buffer.from(b.subarray(0, 8)).equals(LOCK_MAGIC);
export async function lockBackup(data: Uint8Array, password: string): Promise<Buffer> {
  const c = await import("node:crypto");
  const salt = c.randomBytes(16);
  const iv = c.randomBytes(12);
  const key = c.scryptSync(password, salt, 32);
  const cipher = c.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([LOCK_MAGIC, salt, iv, cipher.getAuthTag(), body]);
}
export async function openBackup(data: Uint8Array, password: string): Promise<Buffer> {
  const c = await import("node:crypto");
  const b = Buffer.from(data);
  if (!isLocked(b)) return b;
  const salt = b.subarray(8, 24);
  const iv = b.subarray(24, 36);
  const tag = b.subarray(36, 52);
  const d = c.createDecipheriv("aes-256-gcm", c.scryptSync(password, salt, 32), iv);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(b.subarray(52)), d.final()]);
  } catch {
    throw new Error("That password does not open this backup.");
  }
}

/**
 * O-15: put the files from a files backup back. A row that is already there (restored from the main backup) gets its
 * file back; a row that is not there is added. Nothing else is changed or deleted.
 */
export async function restoreFiles(gz: Uint8Array, exec: { execute: typeof db.execute } = db) {
  const { gunzipSync } = await import("node:zlib");
  const parsed = JSON.parse(gunzipSync(Buffer.from(gz)).toString("utf8")) as { tables: Record<string, Record<string, unknown>[]> };
  const result: Record<string, { updated: number; added: number }> = {};
  for (const [t, rows] of Object.entries(parsed.tables)) {
    const name = tName(t);
    const keys = await keyColumns(t);
    const fileCols = (await exec.execute(sql`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${t} AND data_type = 'bytea'`)).rows.map((x) => String((x as { c: string }).c));
    const r = { updated: 0, added: 0 };
    for (const row of rows) {
      const rec = sql`json_populate_record(NULL::${sql.raw(name)}, ${JSON.stringify(row)}::json)`;
      if (keys.length && fileCols.length) {
        const set = sql.join(fileCols.map((c) => sql`${sql.raw(tName(c))} = j.${sql.raw(tName(c))}`), sql`, `);
        const match = sql.join(keys.map((k) => sql`${sql.raw(name)}.${sql.raw(tName(k))} = j.${sql.raw(tName(k))}`), sql` AND `);
        const u = await exec.execute(sql`UPDATE ${sql.raw(name)} SET ${set} FROM (SELECT * FROM ${rec}) j WHERE ${match} RETURNING 1`);
        if (u.rows.length) {
          r.updated++;
          continue;
        }
      }
      await exec.execute(sql`INSERT INTO ${sql.raw(name)} SELECT * FROM ${rec}`);
      r.added++;
    }
    result[t] = r;
  }
  return result;
}

/** Deep check 0600 M36: named by the New York date (a Saturday-night backup was named after Sunday in UTC). */
export const backupFileName = (now = new Date()) => `hupup-backup-${todayISO(now)}.json.gz`;

/**
 * Restore a backup made by buildBackup into an EMPTY database (gap review, Nov 26, 2026): never overwrites or deletes
 * anything. A table that already has rows is skipped and reported. Tables are filled in as many passes as their links
 * need (an order after its customer); each table's id counter is moved past the highest id restored. Left-out columns
 * (keys, passwords, codes) come back empty and must be set again by hand.
 */
export async function restoreBackup(gz: Buffer | Uint8Array, exec: { execute: typeof db.execute } = db, password?: string) {
  const { gunzipSync } = await import("node:zlib");
  if (isLocked(gz)) gz = await openBackup(gz, password ?? ""); // O-16: a locked backup needs its password
  const parsed = JSON.parse(gunzipSync(Buffer.from(gz)).toString("utf8")) as { tables: Record<string, Record<string, unknown>[]> };
  const restored: Record<string, number> = {};
  const skipped: Record<string, string> = {};
  const exists = new Set((await exec.execute(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)).rows.map((r) => String((r as { table_name: string }).table_name)));
  let pending = Object.keys(parsed.tables).filter((t) => {
    if (!exists.has(t)) return (skipped[t] = "no such table here"), false;
    return true;
  });
  for (const t of [...pending]) {
    const n = Number(((await exec.execute(sql.raw(`SELECT count(*)::int AS n FROM "${t.replace(/"/g, "")}"`))).rows[0] as { n: number }).n);
    if (n > 0) {
      skipped[t] = `already has ${n} rows (nothing changed)`;
      pending = pending.filter((x) => x !== t);
    }
  }
  for (let pass = 0; pending.length && pass < 20; pass++) {
    const failed: string[] = [];
    for (const t of pending) {
      const rows = parsed.tables[t];
      const name = t.replace(/"/g, "");
      try {
        if (rows.length) {
          await exec.execute(sql`INSERT INTO ${sql.raw(`"${name}"`)} SELECT * FROM json_populate_recordset(NULL::${sql.raw(`"${name}"`)}, ${JSON.stringify(rows)}::json)`);
          const hasId = rows.some((r) => typeof r.id === "number");
          if (hasId) await exec.execute(sql.raw(`SELECT setval(pg_get_serial_sequence('"${name}"', 'id'), (SELECT max(id) FROM "${name}"))`)).catch(() => null);
        }
        restored[t] = rows.length;
      } catch (e) {
        failed.push(t);
        skipped[t] = (e as Error).message.slice(0, 200);
      }
    }
    if (failed.length === pending.length) break; // no progress: report what could not be restored
    for (const t of pending) if (!failed.includes(t)) delete skipped[t];
    pending = failed;
  }
  return { restored, skipped };
}

/**
 * Admin idea #12 (Abraham, Dec 4, 2026): every table of the business data in one Excel workbook, one sheet per
 * table, with the same things left out as the full backup (secret columns and settings, sign-in tables, raw emails,
 * file contents). Switch excelBackupOn (Off). Options: excelBackupVia "download" (to start) or "email" (to the
 * Owner's own address, free through Resend), and excelBackupTables (empty = every table, or a list of table names).
 * Excel holds at most 1,048,575 rows per sheet and 32,767 characters per cell: longer is cut and said so.
 */
export const EXCEL_MAX_ROWS = 1_048_575;
export const EXCEL_MAX_CELL = 32_767;
export const EXCEL_DOWNLOAD_LIMIT = 4_400_000; // a download over this is too big for the website (Vercel's 4.5 MB)

export function excelTables(raw: unknown, all: string[]): string[] {
  const want = String(raw ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  const ok = all.filter((t) => !SKIP_TABLES.has(t));
  return want.length ? ok.filter((t) => want.includes(t)) : ok;
}

function excelCell(v: unknown): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (isBytes(v)) return "(file content left out)";
  if (v instanceof Date || typeof v === "number" || typeof v === "boolean") return v;
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > EXCEL_MAX_CELL ? `${s.slice(0, EXCEL_MAX_CELL - 40)} (cut: too long for one Excel cell)` : s;
}

export async function buildExcelBackup(tablesSetting: unknown = "") {
  const { buildXlsx, sheetName } = await import("@/lib/xlsx");
  const used = new Set<string>();
  const sheets: import("@/lib/xlsx").Sheet[] = [];
  const counts: Record<string, number> = {};
  const cut: string[] = [];
  for (const t of excelTables(tablesSetting, await publicTables())) {
    const rows: Record<string, unknown>[] = [];
    for await (const page of tablePages(t)) {
      for (const r of page) {
        if (rows.length >= EXCEL_MAX_ROWS) break;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) if (!SECRET_COLUMN.test(k)) out[k] = v;
        if ((t === "app_settings" || t === "config_versions") && SECRET_SETTING.test(String(r.key ?? ""))) { out.value = "(secret left out)"; if (t === "config_versions") out.previous = "(secret left out)"; }
        rows.push(out);
      }
      if (rows.length >= EXCEL_MAX_ROWS) { cut.push(t); break; }
    }
    const header = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    sheets.push({ name: sheetName(t, used), header: header.length ? header : ["(no rows)"], rows: rows.map((r) => header.map((h) => excelCell(r[h]))) });
    counts[t] = rows.length;
  }
  return { xlsx: buildXlsx(sheets), counts, cut };
}

export const excelBackupFileName = (now = new Date()) => `hup-up-attractions-all-data-${now.toISOString().slice(0, 10)}.xlsx`;
