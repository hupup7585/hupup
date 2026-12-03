import { and, desc, eq, gte, lte, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, maskAccountNumbers } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026), 4.3: reconcile a bank or card account to its statement. Books Options,
 * "Statement Reconciliation": "" (today) off; "on": Bookkeeping, Bank and Card, Reconcile to a Statement.
 *  - The statement lines uploaded for the account and dates, the statement's beginning and ending balances: beginning
 *    plus the lines must equal ending (a missing or doubled import shows as a difference).
 *  - Every line must be matched or ignored; lines still waiting are listed.
 *  - Entries in the books in those dates (not cash) that no statement line matched are listed apart (deposits in
 *    transit, checks not cleared yet) for a person to check.
 *  - "Reconciled" only at a zero difference with no lines waiting, or with an adjustment the Owner approves with a note.
 *  - Completed: a snapshot kept for good (lines, the books' items not cleared, balances, who, when, the statement
 *    file). Reopening: Owner only, with a reason; the snapshot stays. Lines in a completed reconciliation never change
 *    by themselves (only lines still waiting are ever matched or ignored).
 */
export async function reconcileOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksReconciliation")) === "on";
}

const iso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function reconcileView(account: "bank" | "card", from: string, to: string, beginningCents: number, endingCents: number) {
  if (!iso(from) || !iso(to) || from > to) throw new BooksError("Enter the statement's first and last dates.");
  const lines = await db
    .select()
    .from(schema.bookBankLines)
    .where(and(eq(schema.bookBankLines.account, account), gte(schema.bookBankLines.lineDate, from), lte(schema.bookBankLines.lineDate, to)))
    .orderBy(schema.bookBankLines.lineDate, schema.bookBankLines.id);
  const linesCents = lines.reduce((t, l) => t + l.amountCents, 0);
  const differenceCents = endingCents - (beginningCents + linesCents);
  const waiting = lines.filter((l) => l.status === "unmatched");
  const matched = new Set<number>();
  for (const l of await db.select({ ids: schema.bookBankLines.matchedEntryIds }).from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "matched"))) for (const x of l.ids ?? []) matched.add(x);
  const entries = await db
    .select({ id: schema.bookEntries.id, date: schema.bookEntries.entryDate, kind: schema.bookEntries.kind, cents: schema.bookEntries.amountCents, method: schema.bookEntries.method })
    .from(schema.bookEntries)
    .where(and(gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to), ne(schema.bookEntries.method, "cash")));
  const uncleared = entries.filter((e) => !matched.has(e.id));
  return { account, from, to, beginningCents, endingCents, lines, linesCents, differenceCents, waiting, uncleared };
}

export async function completeReconciliation(
  input: { account: "bank" | "card"; from: string; to: string; beginningCents: number; endingCents: number; adjustmentNote?: string | null; statementFileId?: number | null },
  s: { role: string; userId: number | null },
) {
  if (!(await reconcileOn())) throw new BooksError("Statement reconciliation is off (Books Options).");
  const v = await reconcileView(input.account, input.from, input.to, input.beginningCents, input.endingCents);
  const [open] = await db
    .select({ id: schema.bookReconciliations.id })
    .from(schema.bookReconciliations)
    .where(and(eq(schema.bookReconciliations.account, input.account), eq(schema.bookReconciliations.status, "completed"), lte(schema.bookReconciliations.periodFrom, input.to), gte(schema.bookReconciliations.statementDate, input.from)))
    .limit(1);
  if (open) throw new BooksError("These dates are already in a completed reconciliation. The Owner can reopen it first.");
  const note = (input.adjustmentNote ?? "").trim();
  const clean = v.differenceCents === 0 && v.waiting.length === 0;
  if (!clean) {
    if (s.role !== "owner") throw new BooksError(v.waiting.length ? `${v.waiting.length} statement line${v.waiting.length === 1 ? " is" : "s are"} still waiting. Match or ignore ${v.waiting.length === 1 ? "it" : "them"} first.` : "The difference is not zero. Only the Owner can approve an adjustment, with a note.");
    if (!note) throw new BooksError("Write why the Owner approves this adjustment.");
  }
  const [r] = await db
    .insert(schema.bookReconciliations)
    .values({
      account: input.account,
      periodFrom: input.from,
      statementDate: input.to,
      beginningCents: input.beginningCents,
      endingCents: input.endingCents,
      linesCents: v.linesCents,
      differenceCents: v.differenceCents,
      adjustmentCents: clean ? 0 : v.differenceCents,
      adjustmentNote: clean ? null : note.slice(0, 500),
      snapshot: {
        lines: v.lines.map((l) => ({ id: l.id, date: l.lineDate, description: maskAccountNumbers(l.description), cents: l.amountCents, status: l.status })),
        uncleared: v.uncleared.map((e) => ({ id: e.id, date: e.date, kind: e.kind, cents: e.cents, method: e.method })),
      },
      statementFileId: input.statementFileId ?? null,
      completedBy: s.userId,
    })
    .returning();
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "books.reconciliation_completed", entityType: "book_reconciliation", entityId: String(r.id), after: { account: r.account, from: r.periodFrom, to: r.statementDate, differenceCents: r.differenceCents, adjustmentNote: r.adjustmentNote } });
  return r;
}

export async function reopenReconciliation(id: number, reason: string, s: { role: string; userId: number | null }) {
  if (s.role !== "owner") throw new BooksError("Only the Owner can reopen a reconciliation.");
  const why = (reason ?? "").trim();
  if (!why) throw new BooksError("Write why it is reopened.");
  const [r] = await db
    .update(schema.bookReconciliations)
    .set({ status: "reopened", reopenedBy: s.userId, reopenedAt: new Date(), reopenReason: why.slice(0, 500) })
    .where(and(eq(schema.bookReconciliations.id, id), eq(schema.bookReconciliations.status, "completed")))
    .returning();
  if (!r) throw new BooksError("That reconciliation was not found or is already reopened.");
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "books.reconciliation_reopened", entityType: "book_reconciliation", entityId: String(id), after: { reason: why } });
  return r;
}

export async function listReconciliations() {
  return db.select().from(schema.bookReconciliations).orderBy(desc(schema.bookReconciliations.statementDate), desc(schema.bookReconciliations.id));
}

export async function reconciliationById(id: number) {
  const [r] = await db.select().from(schema.bookReconciliations).where(eq(schema.bookReconciliations.id, id));
  return r ?? null;
}

/** Statement lines that are in a completed reconciliation (never changed by themselves). */
export async function reconciledLineIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const out = new Set<number>();
  for (const r of await db.select({ snap: schema.bookReconciliations.snapshot }).from(schema.bookReconciliations).where(eq(schema.bookReconciliations.status, "completed")))
    for (const l of r.snap.lines) if (ids.includes(l.id)) out.add(l.id);
  return out;
}
