/* The QuickBooks Desktop IIF export as it was before Books deep check B-18 (Dec 3, 2026), kept to prove the defaults give the same file. */
import { KIND_LABEL, type EntryKind } from "@/lib/books";
import type { schema } from "@/lib/db";
// Books audit Dec 4, 2026: the memo shows the order number staff see (was the internal id); only that changed
import { orderNumber } from "@/lib/order-number";

type Entry = typeof schema.bookEntries.$inferSelect;

/** QuickBooks Desktop IIF general journal: each entry as a two-line transaction (bank account vs income/expense account). */
export function oldQuickbooksIif(entries: Entry[]) {
  const lines = ["!TRNS\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tMEMO", "!SPL\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tMEMO", "!ENDTRNS"];
  const clean = (s: string | null | undefined) => (s ?? "").replace(/[\t\r\n]/g, " ");
  for (const e of entries) {
    const d = `${e.entryDate.slice(5, 7)}/${e.entryDate.slice(8, 10)}/${e.entryDate.slice(0, 4)}`;
    const inflow = ["income", "deposit", "cancellation_fee"].includes(e.kind);
    const amt = (inflow ? e.amountCents : -e.amountCents) / 100;
    const acct = e.kind === "income" ? "Rental Income" : e.kind === "expense" ? clean(e.category) || "Uncategorized Expense" : KIND_LABEL[e.kind as EntryKind] ?? e.kind;
    const memo = clean(e.notes || `${KIND_LABEL[e.kind as EntryKind] ?? e.kind}${e.orderId ? ` booking ${orderNumber(e.orderId)}` : ""}`);
    lines.push(`TRNS\tGENERAL JOURNAL\t${d}\tChecking\t${clean(e.party || e.personName)}\t${amt.toFixed(2)}\t${memo}`);
    // Deep check Nov 30 15:00 C18: the sales tax in a payment or a refund goes to Sales Tax Payable, never to income
    // (the app's own P&L leaves it out of income); the rest goes to the entry's account
    const tax = (e.kind === "income" || e.kind === "refund") && (e.taxCents ?? 0) > 0 && (e.taxCents ?? 0) <= e.amountCents ? e.taxCents! : 0;
    const taxAmt = ((inflow ? 1 : -1) * tax) / 100;
    lines.push(`SPL\tGENERAL JOURNAL\t${d}\t${acct}\t${clean(e.party || e.personName)}\t${(-(amt - taxAmt)).toFixed(2)}\t${memo}`);
    if (tax) lines.push(`SPL\tGENERAL JOURNAL\t${d}\tSales Tax Payable\t${clean(e.party || e.personName)}\t${(-taxAmt).toFixed(2)}\t${memo}`);
    lines.push("ENDTRNS");
  }
  return lines.join("\r\n") + "\r\n";
}
