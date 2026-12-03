import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P1-11, choice X4: confirm again before sensitive Books actions (reopening a locked
 * month or a reconciled statement). Books Options, "Confirm Again Before Reopening":
 *  - "" (today): the reason and the "Are you sure" box, as now.
 *  - "typed": the Owner also types the month (or the statement date) to confirm; a mistyped one stops the reopen.
 * The one-time code choice is not built: a text costs money (open question for Abraham). While on, Overview shows
 * the Owner every month and statement reopened in the last 60 days and not closed again.
 */
export async function confirmAgainOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksConfirmAgain")) === "typed";
}

/** Throws unless the typed text is the expected word (spaces and letter case are ignored). */
export function checkTyped(expected: string, typed: string | null | undefined) {
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm(typed ?? "") !== norm(expected)) throw new BooksError(`To confirm, type ${expected} exactly.`);
}

/** Applies the check only when the option is on. */
export async function requireTypedConfirm(expected: string, typed: string | null | undefined) {
  if (await confirmAgainOn()) checkTyped(expected, typed);
}

/** The Owner's notice: months and statements reopened and still open, newest first (last 60 days). */
export async function reopenedNotice(now = new Date()) {
  const since = now.getTime() - 60 * 86_400_000;
  const months = (await db.select().from(schema.bookLocks).where(eq(schema.bookLocks.status, "reopened")).orderBy(desc(schema.bookLocks.reopenedAt)))
    .filter((l) => (l.reopenedAt?.getTime() ?? 0) >= since)
    .map((l) => ({ what: `Month ${l.month}`, at: l.reopenedAt!, reason: l.reopenReason ?? "" }));
  const recs = (await db.select().from(schema.bookReconciliations).where(eq(schema.bookReconciliations.status, "reopened")).orderBy(desc(schema.bookReconciliations.reopenedAt)))
    .filter((r) => (r.reopenedAt?.getTime() ?? 0) >= since)
    .map((r) => ({ what: `Statement ${r.statementDate}`, at: r.reopenedAt!, reason: r.reopenReason ?? "" }));
  return [...months, ...recs].sort((a, b) => b.at.getTime() - a.at.getTime());
}
