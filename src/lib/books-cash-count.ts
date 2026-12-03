import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, assertNoCardNumber, bookAudit } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P4-15: the end-of-day cash count. Books Options, "End-of-Day Cash Count": ""
 * (today) not shown; "on": Payments shows a form to enter the cash counted; the books' expected cash is the cash
 * received and not deposited yet (with "Track Cash and Checks Until Deposited" on) or else the cash received that
 * day. The count is kept (book_records, kind cash_count) with the difference (over or short). A supervisor (the Owner,
 * or a manager who did not make the count) reviews it with a note. Nothing in the books is changed: an over or short
 * amount is entered by a person, if at all.
 */
export async function cashCountOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksCashCount")) === "on";
}

export async function expectedCash(day: string) {
  const D = await import("@/lib/books-deposits");
  const from = await D.trackDepositsFrom();
  if (from) {
    const open = (await D.undeposited(from)).filter((e) => e.method === "cash" && e.entryDate <= day);
    return { cents: open.reduce((t, e) => t + e.amountCents, 0), basis: "Cash received and not deposited yet" };
  }
  const { MONEY_IN } = await import("@/lib/books");
  const rows = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.entryDate, day), eq(schema.bookEntries.method, "cash")));
  const cents = rows.reduce((t, e) => t + (MONEY_IN.includes(e.kind as never) ? e.amountCents : e.kind === "refund" ? -e.amountCents : 0), 0);
  return { cents, basis: "Cash received that day" };
}

export async function recordCashCount(day: string, countedCents: number, userId: number | null, note = "") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BooksError("Enter the day counted.");
  if (!Number.isInteger(countedCents) || countedCents < 0) throw new BooksError("Enter the cash counted.");
  assertNoCardNumber(note); // Books audit (Dec 3, 2026): never a card number in the note
  const exp = await expectedCash(day);
  const diff = countedCents - exp.cents;
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: "cash_count", title: `Cash count ${day}`, startsOn: day, amountCents: countedCents, details: { expectedCents: String(exp.cents), differenceCents: String(diff), basis: exp.basis, ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}) }, createdBy: userId, status: "open" })
    .returning();
  await bookAudit(userId, "cash_counted", "book_record", r.id, { day, countedCents, expectedCents: exp.cents, differenceCents: diff });
  return { record: r, expectedCents: exp.cents, differenceCents: diff };
}

export async function reviewCashCount(id: number, staff: { role: string; userId: number | null }, note: string) {
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.kind, "cash_count")));
  if (!r) throw new BooksError("Cash count not found.");
  if (r.status !== "open") throw new BooksError("That count was already reviewed.");
  if (staff.role !== "owner" && (staff.role !== "manager" || (r.createdBy !== null && r.createdBy === staff.userId))) throw new BooksError("A supervisor reviews the count: the Owner, or a manager who did not count it.");
  if (Number(r.details.differenceCents) !== 0 && !note.trim()) throw new BooksError("Write what was found about the difference.");
  await db.update(schema.bookRecords).set({ status: "closed", decidedBy: staff.userId, decidedAt: new Date(), details: { ...r.details, review: note.trim().slice(0, 300) } }).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.status, "open")));
  await bookAudit(staff.userId, "cash_count_reviewed", "book_record", id, { note: note.trim() || null });
}

export async function recentCashCounts() {
  return db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, "cash_count")).orderBy(desc(schema.bookRecords.startsOn), desc(schema.bookRecords.id)).limit(30);
}
