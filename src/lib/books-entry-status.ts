import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026) P1-4: the stages an entry goes through, kept distinct and shown. Books Options,
 * "Entry Status Column": "" (today) not shown; "on": the Ledger shows each entry's status. Read only, worked out from
 * what is already kept (nothing is stored or changed):
 *  - Correction: it fixes another entry. Corrected: a later entry fixes it.
 *  - Matched to Bank: a bank or card line is matched to it. Reconciled: that line is inside a reconciled statement.
 *  - Month Closed: its month is locked (shown with the others, e.g. "Reconciled, Month Closed").
 *  - Posted: none of these.
 * Books Spec P1-6: the posting date is the day the entry was recorded (created_at, New York), shown under the status;
 * the entry date stays the transaction date.
 * Draft, pending and approved stages belong to journal entries (General Ledger tab), which already show them.
 */
export async function entryStatusOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksEntryStatus")) === "on";
}

export async function entryStatuses(entries: { id: number; entryDate: string; correctsId: number | null }[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!entries.length) return out;
  const ids = entries.map((e) => e.id);
  const corrected = new Set((await db.select({ c: schema.bookEntries.correctsId }).from(schema.bookEntries).where(inArray(schema.bookEntries.correctsId, ids))).map((r) => r.c));
  const lines = await db.select({ account: schema.bookBankLines.account, date: schema.bookBankLines.lineDate, ids: schema.bookBankLines.matchedEntryIds }).from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "matched"));
  const recs = await db.select({ account: schema.bookReconciliations.account, from: schema.bookReconciliations.periodFrom, to: schema.bookReconciliations.statementDate }).from(schema.bookReconciliations).where(eq(schema.bookReconciliations.status, "completed"));
  const matched = new Map<number, boolean>(); // entry -> reconciled?
  for (const l of lines) {
    const rec = recs.some((r) => r.account === l.account && l.date >= r.from && l.date <= r.to);
    for (const id of l.ids ?? []) matched.set(id, (matched.get(id) ?? false) || rec);
  }
  const locked = new Set((await db.select({ m: schema.bookLocks.month }).from(schema.bookLocks).where(eq(schema.bookLocks.status, "locked"))).map((r) => r.m));
  for (const e of entries) {
    const parts: string[] = [];
    if (e.correctsId) parts.push("Correction");
    else if (corrected.has(e.id)) parts.push("Corrected");
    if (matched.has(e.id)) parts.push(matched.get(e.id) ? "Reconciled" : "Matched to Bank");
    if (locked.has(e.entryDate.slice(0, 7))) parts.push("Month Closed");
    out.set(e.id, parts.length ? parts.join(", ") : "Posted");
  }
  return out;
}
