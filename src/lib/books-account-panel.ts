import type { StatementRow } from "@/lib/books-statement-styles";

/**
 * Books Spec P2-21 (Abraham, Dec 3, 2026): one panel with a customer's whole account: invoiced, paid, credit notes,
 * refunds, balance, the oldest unpaid due date, days overdue and a status. Books Options, "Customer Account Panel":
 * "" (today) not shown; "on": shown above the customer's statement in Admin (not printed). Read only, from the same
 * numbers as the statement and the invoice list.
 */
export type AccountPanel = {
  invoicedCents: number;
  paidCents: number;
  creditCents: number;
  refundCents: number;
  balanceCents: number;
  oldestDue: string | null;
  daysOverdue: number;
  status: "Nothing Owed" | "Current" | "Overdue" | "Credit Owed to Customer";
};

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function accountPanel(rows: StatementRow[], open: { dueDate: string; balanceCents: number }[], today: string): AccountPanel {
  const sum = (f: (r: StatementRow) => boolean) => rows.filter(f).reduce((t, r) => t + Math.abs(r.cents), 0);
  const balance = rows.at(-1)?.balanceCents ?? 0;
  const owed = open.filter((i) => i.balanceCents > 0).map((i) => i.dueDate).sort();
  const oldestDue = owed[0] ?? null;
  const daysOverdue = oldestDue && oldestDue < today ? days(oldestDue, today) : 0;
  return {
    invoicedCents: sum((r) => r.what === "Invoice"),
    paidCents: sum((r) => r.what.startsWith("Payment")),
    creditCents: sum((r) => r.what === "Credit note"),
    refundCents: sum((r) => r.what.startsWith("Refund")),
    balanceCents: balance,
    oldestDue,
    daysOverdue,
    status: balance < 0 ? "Credit Owed to Customer" : balance === 0 ? "Nothing Owed" : daysOverdue > 0 ? "Overdue" : "Current",
  };
}

export async function panelOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksAccountPanel")) === "on";
}
