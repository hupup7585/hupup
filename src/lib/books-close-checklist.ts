import { and, eq, gte, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P1-13 (D2.3; Dec 3, 2026): the month close checklist, shown before a month is locked. Books Options,
 * "Month Close Checklist": "" (today) not shown, locking as before; "show": Bookkeeping, Settings shows the checklist
 * for a month; "block": the same, and a month can be locked only when nothing on the list is open. Read only.
 */
export type CloseItem = { key: string; label: string; count: number; cents: number | null; open: boolean; note?: string };

export async function closeChecklistMode(): Promise<"" | "show" | "block"> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksCloseChecklist");
  return v === "show" || v === "block" ? v : "";
}

export async function closeChecklist(month: string): Promise<CloseItem[]> {
  const from = `${month}-01`;
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const out: CloseItem[] = [];
  const sum = (xs: { c: number }[]) => xs.reduce((t, x) => t + x.c, 0);

  const waiting = await db.select({ c: schema.bookBankLines.amountCents }).from(schema.bookBankLines).where(and(eq(schema.bookBankLines.status, "unmatched"), gte(schema.bookBankLines.lineDate, from), lte(schema.bookBankLines.lineDate, end)));
  out.push({ key: "bank", label: "Bank and card lines not matched or ignored", count: waiting.length, cents: sum(waiting), open: waiting.length > 0 });

  const { reconcileOn } = await import("@/lib/books-reconcile");
  if (await reconcileOn()) {
    const done = await db.select({ id: schema.bookReconciliations.id }).from(schema.bookReconciliations).where(and(eq(schema.bookReconciliations.account, "bank"), eq(schema.bookReconciliations.status, "completed"), lte(schema.bookReconciliations.periodFrom, from), gte(schema.bookReconciliations.statementDate, end)));
    out.push({ key: "reconciled", label: "Bank statement reconciled for the whole month", count: done.length ? 0 : 1, cents: null, open: !done.length });
  }

  const { undeposited, trackDepositsFrom } = await import("@/lib/books-deposits");
  if (await trackDepositsFrom()) {
    const und = (await undeposited()).filter((e) => e.entryDate <= end);
    out.push({ key: "undeposited", label: "Cash and checks received by month end, not deposited", count: und.length, cents: und.reduce((t, e) => t + e.amountCents, 0), open: und.length > 0 });
  }

  const { openBills, openInvoices } = await import("@/lib/books");
  const bills = (await openBills(end)).filter((b) => b.balanceCents > 0 && b.dueDate <= end);
  out.push({ key: "bills", label: "Bills due by month end and not paid", count: bills.length, cents: bills.reduce((t, b) => t + b.balanceCents, 0), open: bills.length > 0 });
  const inv = (await openInvoices(end)).filter((i) => i.balanceCents > 0 && i.dueDate <= end);
  out.push({ key: "invoices", label: "Customer invoices overdue at month end", count: inv.length, cents: inv.reduce((t, i) => t + i.balanceCents, 0), open: false, note: "A customer can owe money past month end: listed to check, never blocks the close." });

  const req = await db.select({ c: schema.refundRequests.amountCents }).from(schema.refundRequests).where(eq(schema.refundRequests.status, "pending"));
  out.push({ key: "refunds", label: "Refund requests waiting for the Owner", count: req.length, cents: sum(req), open: req.length > 0 });

  const { missingReceipts } = await import("@/lib/books-reports");
  const mr = await missingReceipts(from, end);
  if (mr) out.push({ key: "receipts", label: `Expenses over $${(mr.overCents / 100).toFixed(2)} with no receipt`, count: mr.rows.length, cents: mr.rows.reduce((t, e) => t + e.amountCents, 0), open: mr.rows.length > 0 });

  const unmatchedPayouts = (await (await import("@/lib/books-reports")).payoutReconciliation(from, end)).filter((p) => !p.matched);
  out.push({ key: "payouts", label: "Card payouts not found in the bank", count: unmatchedPayouts.length, cents: unmatchedPayouts.reduce((t, p) => t + p.expectedCents, 0), open: unmatchedPayouts.length > 0 });

  return out;
}

/** Throws a plain sentence when the mode blocks and something is open. */
export async function assertCanClose(month: string) {
  if ((await closeChecklistMode()) !== "block") return;
  const open = (await closeChecklist(month)).filter((i) => i.open);
  if (open.length) throw new Error(`Not locked: ${open.map((i) => `${i.label} (${i.count})`).join("; ")}.`);
}
