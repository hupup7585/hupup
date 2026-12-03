import { and, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, MONEY_IN } from "@/lib/books";

/**
 * Books deep check B-33 (Dec 3, 2026): cash and checks received stay "Not deposited" until the Owner records the bank
 * deposit they went in (Money in, Payments, Make a Bank Deposit). The bank matcher then matches the bank's deposit line
 * to the deposit's total. Only with "Track Cash and Checks Until Deposited" set to a start date (Off to start); entries
 * dated before that date are never listed. The entries are never changed.
 */
export function parseTrackFrom(raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : null;
}

export async function trackDepositsFrom(): Promise<string | null> {
  const { booksOptionNow } = await import("@/lib/books-options");
  return parseTrackFrom(await booksOptionNow("booksTrackDeposits"));
}

type Entry = typeof schema.bookEntries.$inferSelect;

/** Cash and checks received since the start date, not corrected and not in a deposit yet. */
export async function undeposited(from?: string | null): Promise<Entry[]> {
  const since = from ?? (await trackDepositsFrom());
  if (!since) return [];
  const rows = await db
    .select()
    .from(schema.bookEntries)
    .where(and(gte(schema.bookEntries.entryDate, since), inArray(schema.bookEntries.kind, [...MONEY_IN]), inArray(schema.bookEntries.method, ["cash", "check"]), sql`${schema.bookEntries.amountCents} > 0`, sql`${schema.bookEntries.correctsId} IS NULL`));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const corrected = new Set((await db.select({ id: schema.bookEntries.correctsId }).from(schema.bookEntries).where(and(isNotNull(schema.bookEntries.correctsId), inArray(schema.bookEntries.correctsId, ids)))).map((r) => r.id!));
  const inDeposit = new Set((await db.select({ id: schema.bookDepositItems.entryId }).from(schema.bookDepositItems).where(inArray(schema.bookDepositItems.entryId, ids))).map((r) => r.id));
  return rows.filter((r) => !corrected.has(r.id) && !inDeposit.has(r.id)).sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.id - b.id);
}

export async function makeDeposit(entryIds: number[], depositDate: string, userId: number | null, notes?: string | null) {
  const from = await trackDepositsFrom();
  if (!from) throw new BooksError("Tracking cash and checks until deposited is off. Turn it on in Bookkeeping, Settings, Books Options.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depositDate)) throw new BooksError("Enter the deposit date.");
  const ids = [...new Set(entryIds.filter((i) => Number.isInteger(i) && i > 0))];
  if (!ids.length) throw new BooksError("Tick the cash and checks that went in this deposit.");
  // read before the transaction (a read outside it, while it holds the connection, would wait for it)
  const open = new Map((await undeposited(from)).map((e) => [e.id, e]));
  const picked = ids.map((i) => open.get(i));
  if (picked.some((e) => !e)) throw new BooksError("One of the ticked lines was already deposited or is not cash or a check. Reload the page.");
  if (picked.some((e) => e!.entryDate > depositDate)) throw new BooksError("A deposit can't be dated before the money in it was received.");
  const total = picked.reduce((t, e) => t + e!.amountCents, 0);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('book-deposits'))`);
    // pressed twice at once: the second finds the lines taken (each entry is in one deposit at most)
    const [taken] = await tx.select({ id: schema.bookDepositItems.entryId }).from(schema.bookDepositItems).where(inArray(schema.bookDepositItems.entryId, ids)).limit(1);
    if (taken) throw new BooksError("One of the ticked lines was already deposited. Reload the page.");
    const [dep] = await tx.insert(schema.bookDeposits).values({ depositDate, totalCents: total, notes: notes?.trim() || null, createdBy: userId }).returning();
    await tx.insert(schema.bookDepositItems).values(ids.map((entryId) => ({ depositId: dep.id, entryId })));
    await tx.insert(schema.auditLog).values({ userId, action: "books.deposit_made", entityType: "book_deposit", entityId: String(dep.id), after: { depositDate, totalCents: total, entryIds: ids } });
    return dep;
  });
}

/** Each deposit with its entry ids (newest first), for the Payments tab and the bank matcher. */
export async function depositsWithEntries(since?: string) {
  const deps = await db.select().from(schema.bookDeposits).where(since ? gte(schema.bookDeposits.depositDate, since) : undefined);
  if (!deps.length) return [];
  const items = await db.select().from(schema.bookDepositItems).where(inArray(schema.bookDepositItems.depositId, deps.map((d) => d.id)));
  return deps.map((d) => ({ ...d, entryIds: items.filter((i) => i.depositId === d.id).map((i) => i.entryId).sort((a, b) => a - b) })).sort((a, b) => b.depositDate.localeCompare(a.depositDate) || b.id - a.id);
}
