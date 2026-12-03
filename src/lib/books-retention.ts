import { lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026) P5-22: document retention. Books Options, "Keep Books Files For": "" (today) kept
 * for good, nothing listed; a number of years (3 to 30): Settings lists the Owner the receipts and certificates older
 * than that, for review. Nothing is ever deleted here: deleting old files is not built (open question for Abraham,
 * Q14: delete after review, or keep for good). The accountant says how long to keep them (New York and the IRS usually
 * ask for at least 3 years, often 7).
 */
export function retentionYears(raw: string): number | null {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 3 && n <= 30 ? n : null;
}

export async function filesPastRetention(today: string) {
  const years = retentionYears(await (await import("@/lib/books-options")).booksOptionNow("booksRetentionYears"));
  if (!years) return null;
  const cutoff = `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
  const rows = await db
    .select({ id: schema.bookFiles.id, name: schema.bookFiles.name, contentType: schema.bookFiles.contentType, sizeBytes: schema.bookFiles.sizeBytes, createdAt: schema.bookFiles.createdAt })
    .from(schema.bookFiles)
    .where(lt(schema.bookFiles.createdAt, new Date(`${cutoff}T00:00:00-05:00`)))
    .orderBy(schema.bookFiles.createdAt);
  return { years, cutoff, rows };
}
