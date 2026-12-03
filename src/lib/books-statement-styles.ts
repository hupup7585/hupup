/**
 * Books Spec P2-17 (Abraham, Dec 3, 2026): three statement styles. Today's statement is the transaction style (every
 * invoice, credit note and payment with a running balance). Books Options, "Statement Styles": "" (today) only that;
 * "all": the statement page also offers balance forward (everything before a date as one opening line, then the lines
 * from that date) and open item (only the invoices still owed). The row words are drafts until Abraham approves them
 * (the statement can be printed for a customer); the totals are the same numbers as today's statement.
 */
export type StatementRow = { date: string; ref: string; what: string; cents: number; balanceCents: number };
export type StatementStyle = "transaction" | "forward" | "open";

export const STYLE_WORDS_DRAFT = { forward: "Balance forward", due: (d: string) => `Invoice due ${d}` };

export function parseStyle(v: unknown): StatementStyle {
  return v === "forward" || v === "open" ? v : "transaction";
}

/** Balance forward: every line before `from` becomes one opening line dated `from`; the balance at the end is the same. */
export function balanceForward(rows: StatementRow[], from: string): StatementRow[] {
  const before = rows.filter((r) => r.date < from);
  const after = rows.filter((r) => r.date >= from);
  if (!before.length) return after;
  const open = before.at(-1)!.balanceCents;
  return [{ date: from, ref: "", what: STYLE_WORDS_DRAFT.forward, cents: open, balanceCents: open }, ...after];
}

/** Open item: only the invoices with money still owed, oldest first, with a running total. */
export function openItems(invoices: { issueDate: string; dueDate: string; number: string | null; id: number; balanceCents: number }[]): StatementRow[] {
  let bal = 0;
  return invoices
    .filter((i) => i.balanceCents > 0)
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.id - b.id)
    .map((i) => ((bal += i.balanceCents), { date: i.issueDate, ref: i.number ?? `#${i.id}`, what: STYLE_WORDS_DRAFT.due(i.dueDate), cents: i.balanceCents, balanceCents: bal }));
}

export async function stylesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksStatementStyles")) === "all";
}

/** The issued invoices of one customer by name (any capitals and spacing, as the statement), with what is still owed. */
export async function customerInvoices(customerName: string) {
  const wanted = customerName.trim().replace(/\s+/g, " ").toLowerCase();
  const { openInvoices } = await import("@/lib/books");
  return (await openInvoices()).filter((i) => i.customerName.trim().replace(/\s+/g, " ").toLowerCase() === wanted);
}

export async function customerOpenItems(customerName: string): Promise<StatementRow[]> {
  return openItems(await customerInvoices(customerName));
}
