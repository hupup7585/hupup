import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { orderNumber } from "@/lib/order-number"; // the order number staff see (display only)
import { csvCell } from "@/lib/csv-cell";
import { todayISO } from "@/lib/dates";
import { makeZip } from "@/lib/zip";

/**
 * Books deep check B-14 (Dec 3, 2026): the weekly backup leaves file contents out, so receipts, bills and tax-exempt
 * certificates (book_files) were in no backup. This builds a zip of them with an index (what each file is attached
 * to). The Owner can download it any time (Bookkeeping, Settings); with "Back up the Books files" on (Off to start), the
 * weekly backup email carries it too: attached when it is 8 MB or less, else saved in the free R2 storage (one copy,
 * replaced each week) and linked.
 */
export const BOOKS_FILES_ATTACH_MAX = 8 * 1024 * 1024;
export const BOOKS_FILES_R2_KEY = "backups/books-files-latest.zip";

const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 80) || "file";

export async function buildBooksFilesZip(now = new Date()) {
  const files = (await db.execute(sql`SELECT id, name, content_type, size_bytes, data, created_at FROM book_files ORDER BY id`)).rows as { id: number; name: string; content_type: string; size_bytes: number; data: Uint8Array; created_at: string | Date }[];
  const uses = new Map<number, string[]>();
  const add = (id: unknown, what: string) => {
    if (id == null) return;
    const k = Number(id);
    uses.set(k, [...(uses.get(k) ?? []), what]);
  };
  for (const r of (await db.execute(sql`SELECT id, file_id FROM book_entries WHERE file_id IS NOT NULL`)).rows as { id: number; file_id: number }[]) add(r.file_id, `Books entry ${r.id}`);
  for (const r of (await db.execute(sql`SELECT id, file_id FROM book_bills WHERE file_id IS NOT NULL`)).rows as { id: number; file_id: number }[]) add(r.file_id, `Bill ${r.id}`);
  // Books audit Dec 4, 2026: the invoice's own number (as on the invoice), not its internal id; a draft has no number yet
  for (const r of (await db.execute(sql`SELECT id, number, exempt_file_id FROM book_invoices WHERE exempt_file_id IS NOT NULL`)).rows as { id: number; number: string | null; exempt_file_id: number }[]) add(r.exempt_file_id, `Invoice ${r.number ?? `draft (no number yet)`} (tax exempt)`);
  for (const r of (await db.execute(sql`SELECT id, exempt_file_id FROM orders WHERE exempt_file_id IS NOT NULL`)).rows as { id: number; exempt_file_id: number }[]) add(r.exempt_file_id, `Order ${orderNumber(r.id)} (tax exempt)`);
  for (const r of (await db.execute(sql`SELECT id, file_id FROM journal_entries WHERE file_id IS NOT NULL`)).rows as { id: number; file_id: number }[]) add(r.file_id, `Journal entry ${r.id}`);
  const named = files.map((f) => ({ ...f, zipName: `files/${f.id}-${safe(f.name)}` }));
  const index = ["File,Name,Type,Size (bytes),Added,Attached to", ...named.map((f) => [f.zipName, f.name, f.content_type, f.size_bytes, new Date(f.created_at as string).toISOString().slice(0, 10), (uses.get(Number(f.id)) ?? ["Nothing (not attached)"]).join("; ")].map(csvCell).join(","))].join("\r\n");
  const zip = makeZip([{ name: "index.csv", data: Buffer.from(index, "utf8"), date: now }, ...named.map((f) => ({ name: f.zipName, data: Buffer.from(f.data), date: new Date(f.created_at as string) }))]);
  return { zip, count: files.length, bytes: zip.length, fileName: `hupup-books-files-${todayISO(now)}.zip` };
}

/**
 * The part of the weekly backup email for the Books files (only when the option is on): an attachment, or a saved copy
 * in R2 with a link, or (no R2) the download link. Never stops the main backup: a problem here is written in the email.
 */
export async function booksFilesForBackupEmail(now: Date, baseUrl: string, deps: { r2Ready?: () => boolean; r2Put?: (k: string, d: Uint8Array, t: string) => Promise<void>; r2Used?: () => Promise<number> } = {}) {
  const { booksOptionNow } = await import("@/lib/books-options");
  if ((await booksOptionNow("booksFilesBackup")) !== "weekly") return null;
  const link = `${baseUrl}/api/admin/books/files-backup`;
  try {
    const b = await buildBooksFilesZip(now);
    if (!b.count) return { text: "Books files (receipts and certificates): none yet.", attachment: null };
    if (b.bytes <= BOOKS_FILES_ATTACH_MAX) return { text: `Books files (receipts and certificates): ${b.count}, in the attached zip.`, attachment: { filename: b.fileName, content: b.zip.toString("base64") } };
    const r2 = await import("@/lib/r2");
    const ready = deps.r2Ready ?? r2.r2Ready;
    const used = deps.r2Used ?? r2.r2Used;
    const put = deps.r2Put ?? r2.r2Put;
    if (ready() && (await used()) + b.bytes < r2.R2_WARN_BYTES) {
      await put(BOOKS_FILES_R2_KEY, b.zip, "application/zip");
      return { text: `Books files (receipts and certificates): ${b.count}, too big to attach. A copy is saved in the file storage. Download it here:\n${link}?saved=1`, attachment: null };
    }
    return { text: `Books files (receipts and certificates): ${b.count}, too big to attach. Download them here:\n${link}`, attachment: null };
  } catch (e) {
    return { text: `Books files: the zip could not be made this week (${(e as Error).message.slice(0, 120)}). Download them here:\n${link}`, attachment: null };
  }
}
