import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, addEntry, bookAudit } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P1-22, P1-24, P1-26: more ways to settle a bank or card line. Books Options,
 * "Bank Line Tools": "" (today) Match, Ignore and Add to Books only; "on" adds:
 *  - Split: one line into several categories (the parts must add up to the line); each part is a new entry.
 *  - Transfer: a move between the business's own bank and card (for example paying the card from the bank). Both lines
 *    are settled together; nothing is added to income or expenses. Pairs are suggested (opposite amounts, the other
 *    account, within the matching days).
 *  - Flag for the Owner: the line stays waiting, with the question; Overview's money exceptions list it.
 * Every decision is in the audit log with who decided and when (P1-26), and automatic matches are logged per line.
 * Bills: a bill payment is an entry, so a line matches it like any other entry once the payment is recorded.
 */
export async function lineToolsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksBankLineTools")) === "on";
}

async function waiting(id: number) {
  const [l] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id));
  if (!l || l.status !== "unmatched") throw new BooksError("That statement line was not found, or it is already matched or ignored.");
  return l;
}

export const FLAG_PREFIX = "Flagged for the Owner: ";

export async function flagLine(id: number, question: string, userId: number | null) {
  const q = question.trim();
  if (!q) throw new BooksError("Write the question for the Owner.");
  await waiting(id);
  await db.update(schema.bookBankLines).set({ matchNote: `${FLAG_PREFIX}${q.slice(0, 300)}` }).where(eq(schema.bookBankLines.id, id));
  await bookAudit(userId, "line_flagged", "book_bank_line", id, { question: q });
}

/** Pairs of waiting lines that look like a transfer between the bank and the card. */
export async function transferPairs(days: number) {
  const lines = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "unmatched"));
  const out = new Map<number, number>();
  const used = new Set<number>();
  const dayN = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86_400_000;
  for (const a of lines.filter((l) => l.amountCents < 0).sort((x, y) => x.id - y.id)) {
    const b = lines.find((l) => !used.has(l.id) && l.id !== a.id && l.account !== a.account && l.amountCents === -a.amountCents && Math.abs(dayN(l.lineDate) - dayN(a.lineDate)) <= days);
    if (b && !used.has(a.id)) {
      used.add(a.id).add(b.id);
      out.set(a.id, b.id).set(b.id, a.id);
    }
  }
  return out;
}

export async function transferLine(id: number, otherId: number | null, userId: number | null) {
  const a = await waiting(id);
  let b: typeof a | null = null;
  if (otherId) {
    b = await waiting(otherId);
    if (b.account === a.account || b.amountCents !== -a.amountCents) throw new BooksError("The other line must be on the other account, with the opposite amount.");
  }
  const note = b ? `Transfer between own accounts (with the ${b.account === "card" ? "credit card" : "bank account"} line of ${b.lineDate})` : "Transfer between own accounts";
  const ids = b ? [a.id, b.id] : [a.id];
  const done = await db.update(schema.bookBankLines).set({ status: "ignored", matchNote: note }).where(and(inArray(schema.bookBankLines.id, ids), eq(schema.bookBankLines.status, "unmatched"))).returning({ id: schema.bookBankLines.id });
  if (done.length !== ids.length) throw new BooksError("That statement line was already settled.");
  await bookAudit(userId, "line_transfer", "book_bank_line", a.id, { with: b?.id ?? null });
}

/** Splits a line into parts (category and amount in cents, positive); the parts must add up to the line. */
export async function splitLine(id: number, parts: { category: string; cents: number }[], userId: number | null) {
  const l = await waiting(id);
  const used = parts.filter((p) => p.cents);
  if (used.length < 2) throw new BooksError("A split needs at least two parts.");
  if (used.some((p) => !p.category || !Number.isInteger(p.cents) || p.cents <= 0)) throw new BooksError("Each part needs a category and an amount above zero.");
  const total = used.reduce((t, p) => t + p.cents, 0);
  if (total !== Math.abs(l.amountCents)) throw new BooksError(`The parts add up to ${(total / 100).toFixed(2)}; the line is ${(Math.abs(l.amountCents) / 100).toFixed(2)}.`);
  const out = l.amountCents < 0;
  const ids = await db.transaction(async (tx) => {
    const [claimed] = await tx.update(schema.bookBankLines).set({ status: "matched" }).where(and(eq(schema.bookBankLines.id, id), eq(schema.bookBankLines.status, "unmatched"))).returning({ id: schema.bookBankLines.id });
    if (!claimed) throw new BooksError("This line is already matched.");
    const made: number[] = [];
    for (const p of used) {
      const e = await addEntry({ entryDate: l.lineDate, kind: out ? "expense" : "income", category: p.category, amountCents: p.cents, method: l.account === "card" ? "card" : "bank", party: l.description.slice(0, 120), notes: `Part of a split ${l.account} statement line` }, userId, tx);
      made.push(e.id);
    }
    await tx.update(schema.bookBankLines).set({ matchedEntryIds: made, matchNote: `Split into entries number ${made.join(", ")}` }).where(eq(schema.bookBankLines.id, id));
    return made;
  });
  await bookAudit(userId, "line_split", "book_bank_line", id, { parts: used, entries: ids });
  return ids;
}

/** P1-26: logs each line matched automatically (who: the system; when: now). */
export async function auditAutoMatched(beforeIds: number[], userId: number | null) {
  if (!beforeIds.length) return;
  const now = await db.select({ id: schema.bookBankLines.id, ids: schema.bookBankLines.matchedEntryIds, note: schema.bookBankLines.matchNote }).from(schema.bookBankLines).where(and(inArray(schema.bookBankLines.id, beforeIds), eq(schema.bookBankLines.status, "matched")));
  for (const l of now) await bookAudit(userId, "line_auto_matched", "book_bank_line", l.id, { entries: l.ids, note: l.note });
}
