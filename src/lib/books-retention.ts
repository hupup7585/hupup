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

export async function filesPastRetention(today: string) {
  const years = retentionYears(await (await import("@/lib/books-options")).booksOptionNow("booksRetentionYears"));
  if (!years) return null;
  const cutoff = `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
  const rows = await db
    .select({ id: schema.bookFiles.id, name: schema.bookFiles.name, contentType: schema.bookFiles.contentType, sizeBytes: schema.bookFiles.sizeBytes, createdAt: schema.bookFiles.createdAt })
    .from(schema.bookFiles)
    .where(lt(schema.bookFiles.createdAt, await startOfDayEastern(cutoff)))
    .orderBy(schema.bookFiles.createdAt);
  return { years, cutoff, rows };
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
  if (!past?.rows.some((r) => r.id === o.fileId)) throw new BooksError("Only a file older than the years kept can be removed.");
  const { eq } = await import("drizzle-orm");
  const [f] = await db.select().from(schema.bookFiles).where(eq(schema.bookFiles.id, o.fileId));
  if (!f || f.sizeBytes === 0) throw new BooksError("This file was already removed.");
  const fingerprint = (await import("node:crypto")).createHash("sha256").update(f.data).digest("hex");
  await db.update(schema.bookFiles).set({ data: Buffer.alloc(0), sizeBytes: 0 }).where(eq(schema.bookFiles.id, f.id));
  await bookAudit(o.userId, "file_removed_after_review", "book_file", f.id, { before: { sizeBytes: f.sizeBytes, sha256: fingerprint }, after: { sizeBytes: 0 }, name: f.name, saved: f.createdAt.toISOString(), keptYears: past.years });
  return f;
}
