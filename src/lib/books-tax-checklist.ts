import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026) P2-30, P2-35: before a sales tax return is filed. Books Options, "Sales Tax
 * Pre-Filing Checklist": "" (today) not shown; "on": each ended period on the Tax tab shows what to check first, and a
 * period with no sales says the return is still due (a $0 return; New York needs it filed). Read only: it files and
 * pays nothing.
 */
export async function taxChecklistOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksTaxChecklist")) === "on";
}

export type TaxCheck = { key: string; label: string; count: number; ok: boolean };

export async function preFilingChecklist(from: string, to: string): Promise<TaxCheck[]> {
  const out: TaxCheck[] = [];
  const [{ n: lines }] = (await db.execute(sql`SELECT count(*)::int AS n FROM book_bank_lines WHERE status = 'unmatched' AND line_date BETWEEN ${from}::date AND ${to}::date`)).rows as { n: number }[];
  out.push({ key: "bank", label: "Bank and card lines in the period not matched", count: Number(lines), ok: !Number(lines) });
  const { missingOrders } = await import("@/lib/books-missing-orders");
  const missing = await missingOrders(from, to);
  out.push({ key: "books", label: "Bookings whose money paid is not the money in the books", count: missing.length, ok: !missing.length });
  const { taxExemptSales } = await import("@/lib/books-reports");
  const noCert = (await taxExemptSales(from, to)).rows.filter((r) => !r.certificateOnFile).length;
  out.push({ key: "exempt", label: "Tax-exempt sales with no certificate on file", count: noCert, ok: !noCert });
  const { countyFor, ownerCountyTowns } = await import("@/lib/books");
  const extra = await ownerCountyTowns();
  const addr = (await db.execute(sql`SELECT DISTINCT ON (o.id) o.id, o.delivery_address FROM book_entries e JOIN orders o ON o.id = e.order_id WHERE e.entry_date BETWEEN ${from}::date AND ${to}::date AND e.kind IN ('income', 'deposit', 'cancellation_fee', 'refund') ORDER BY o.id LIMIT 5000`)).rows as { id: number; delivery_address: string | null }[];
  const unplaced = addr.filter((r) => countyFor(r.delivery_address, extra) === "Orange (check)").length;
  out.push({ key: "towns", label: "Sales whose town is on no county list (check the county)", count: unplaced, ok: !unplaced });
  const refunds = await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.kind, "refund"), gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to)));
  out.push({ key: "refunds", label: "Refunds in the period (check the tax refunded on each)", count: refunds.length, ok: true });
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = nextMonth(m)) months.push(m);
  const locked = new Set((await db.select({ m: schema.bookLocks.month }).from(schema.bookLocks).where(eq(schema.bookLocks.status, "locked"))).map((r) => r.m));
  const open = months.filter((m) => !locked.has(m)).length;
  out.push({ key: "locks", label: "Months in the period not locked yet (lock them after filing)", count: open, ok: true });
  return out;
}

const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};

/** P2-35: no taxable or exempt sales in an ended period is still a return to file. */
export function noSalesNote(taxableCents: number, exemptCents: number, taxCents: number) {
  return taxableCents === 0 && exemptCents === 0 && taxCents === 0 ? "No sales in this period: the return is still due. File a $0 return on NY Business Online Services and mark it filed with 0.00." : null;
}

/**
 * Books Spec P2-29 (Dec 3, 2026): the return checked against the books before filing (shown with the checklist):
 * the tax on the return, the tax in the books in the same dates (payments less refunds) and the difference, the
 * refunds' tax, use tax to add (when set up), what was paid for the period, what is left to pay, and the sales tax
 * owed in the books at the period end (all periods). Read only.
 */
export async function returnCheck(from: string, to: string, periodLabel: string) {
  const R = await import("@/lib/books-reports");
  const returnTaxCents = (await R.salesTaxSummary(from, to)).taxCents;
  const entries = await R.entriesBetween(from, to);
  const IN = ["income", "deposit", "cancellation_fee"];
  const collected = entries.filter((e) => IN.includes(e.kind)).reduce((t, e) => t + e.taxCents, 0);
  const refundTaxCents = entries.filter((e) => e.kind === "refund").reduce((t, e) => t + e.taxCents, 0);
  const booksTaxCents = collected - refundTaxCents;
  const useTaxCents = (await (await import("@/lib/books-use-tax")).useTaxFor(from, to))?.useTaxCents ?? null;
  const paidCents = (await (await import("@/lib/books-tax-filings")).taxPaidByPeriod([periodLabel])).get(periodLabel) ?? 0;
  const payableAtEndCents = (await R.balanceSheet(to)).taxPayable;
  return {
    returnTaxCents,
    booksTaxCents,
    differenceCents: returnTaxCents - booksTaxCents,
    refundTaxCents,
    useTaxCents,
    paidCents,
    leftToPayCents: returnTaxCents + (useTaxCents ?? 0) - paidCents,
    payableAtEndCents,
  };
}
