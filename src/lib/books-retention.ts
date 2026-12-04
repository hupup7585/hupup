import { lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026) P5-22: document retention. Books Options, "Keep Books Files for": "" (today) kept
 * for good, nothing listed; a number of years (3 to 30): Settings lists the Owner the receipts and certificates older
 * than that, for review. The accountant says how long to keep them (New York and the IRS usually ask for at least 3
 * years, often 7). Q14 (built, Abraham's choice): Books Options "Remove Old Files After Review": empty (today) nothing is
 * ever removed; "afterReview": the Owner may remove one listed file at a time, typing the word remove; its content is cleared but
 * its record (name, date, size, a fingerprint) stays, and the removal is in the Activity log. Never by itself.
 */
export function retentionYears(raw: string): number | null {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 3 && n <= 30 ? n : null;
}

/** Books audit (Dec 4, 2026): midnight New York time, summer time included (was fixed at -05:00, one hour off in summer). */
async function startOfDayEastern(day: string): Promise<Date> {
  const { endOfDayEastern } = await import("@/lib/staff-access");
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  return new Date(endOfDayEastern(addDaysISO(day, -1)).getTime() + 1000);
}

async function stillNeeded(ids: number[], cutoff: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const { and, gte, inArray } = await import("drizzle-orm");
  const { orderNumber } = await import("@/lib/order-number");
  const put = (id: number | null, what: string) => { if (id != null && !out.has(id)) out.set(id, what); };
  for (const o of await db.select({ id: schema.orders.id, f: schema.orders.exemptFileId }).from(schema.orders).where(and(inArray(schema.orders.exemptFileId, ids), gte(schema.orders.eventDate, cutoff)))) put(o.f, `Order ${orderNumber(o.id)}`);
  for (const i of await db.select({ id: schema.bookInvoices.id, n: schema.bookInvoices.number, f: schema.bookInvoices.exemptFileId }).from(schema.bookInvoices).where(and(inArray(schema.bookInvoices.exemptFileId, ids), gte(schema.bookInvoices.issueDate, cutoff)))) put(i.f, `Invoice ${i.n ?? "draft"}`);
  for (const e of await db.select({ id: schema.bookEntries.id, f: schema.bookEntries.fileId }).from(schema.bookEntries).where(and(inArray(schema.bookEntries.fileId, ids), gte(schema.bookEntries.entryDate, cutoff)))) put(e.f, `Books entry ${e.id}`);
  for (const b of await db.select({ id: schema.bookBills.id, f: schema.bookBills.fileId }).from(schema.bookBills).where(and(inArray(schema.bookBills.fileId, ids), gte(schema.bookBills.billDate, cutoff)))) put(b.f, `Bill ${b.id}`);
  return out;
}

export async function filesPastRetention(today: string) {
  const years = retentionYears(await (await import("@/lib/books-options")).booksOptionNow("booksRetentionYears"));
  if (!years) return null;
  const cutoff = `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
  const rows = await db
    .select({ id: schema.bookFiles.id, name: schema.bookFiles.name, contentType: schema.bookFiles.contentType, sizeBytes: schema.bookFiles.sizeBytes, createdAt: schema.bookFiles.createdAt })
    .from(schema.bookFiles)
    .where(lt(schema.bookFiles.createdAt, await startOfDayEastern(cutoff)))
    .orderBy(schema.bookFiles.createdAt);
  // Books audit (Dec 4, 2026): an old file still attached to a record inside the years kept (an exempt certificate
  // reused on a new booking, an entry, bill or invoice dated on or after the cutoff) is still needed: never removed
  const needed = await stillNeeded(rows.map((r) => r.id), cutoff);
  return { years, cutoff, rows: rows.map((r) => ({ ...r, stillNeeded: needed.get(r.id) ?? null })) };
}

export async function removeAfterReviewOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksRetentionRemove")) === "afterReview";
}

/** Q14: the Owner removes one file that is past the years kept, after looking at it. */
export async function removeOldFile(o: { fileId: number; typed: string; today: string; userId: number | null; role: string | undefined }) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!(await removeAfterReviewOn())) throw new BooksError("Old files are kept for good. Books Options, Remove Old Files After Review, can allow removing them.");
  if (o.role !== "owner") throw new BooksError("Only the Owner can remove a file.");
  if (o.typed.trim().toLowerCase() !== "remove") throw new BooksError("Type the word remove to remove this file. It cannot be brought back.");
  const past = await filesPastRetention(o.today);
  const row = past?.rows.find((r) => r.id === o.fileId);
  if (!row) throw new BooksError("Only a file older than the years kept can be removed.");
  if (row.stillNeeded) throw new BooksError(`This file is still needed by ${row.stillNeeded}, inside the years kept. It cannot be removed.`);
  const { eq } = await import("drizzle-orm");
  const [f] = await db.select().from(schema.bookFiles).where(eq(schema.bookFiles.id, o.fileId));
  if (!f || f.sizeBytes === 0) throw new BooksError("This file was already removed.");
  const fingerprint = (await import("node:crypto")).createHash("sha256").update(f.data).digest("hex");
  await db.update(schema.bookFiles).set({ data: Buffer.alloc(0), sizeBytes: 0 }).where(eq(schema.bookFiles.id, f.id));
  await bookAudit(o.userId, "file_removed_after_review", "book_file", f.id, { before: { sizeBytes: f.sizeBytes, sha256: fingerprint }, after: { sizeBytes: 0 }, name: f.name, saved: f.createdAt.toISOString(), keptYears: past!.years });
  return f;
}
