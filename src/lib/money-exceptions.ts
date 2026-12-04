import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO } from "@/lib/jewish-calendar";

/**
 * Website-First specification 7 and the Complete Rental System specification 8.1 (Books plan N3, N4, N5; Dec 3, 2026):
 * the money exceptions a person must look at, in one list, and the daily reconciliation of payments in the books against
 * card payouts and the bank. Books Options, "Money Exceptions": "" (today) not shown; "on": Bookkeeping, Overview shows
 * the list. Read only: nothing here changes, retries, refunds or charges anything; each row links to where a person
 * decides.
 *  - Refunds with no clear answer from the card company, or failed (never retried by themselves).
 *  - Refund requests waiting for the Owner, and requests whose refund failed.
 *  - Chargebacks and disputes still open (with their evidence deadline).
 *  - Card payouts that do not match a bank deposit.
 *  - Bank deposits not matched to the books for over 7 days (Books Option Unmatched Deposit Days).
 *  - Orders whose money paid is not the money in the books (last 5 weeks).
 */
export type MoneyException = { kind: string; label: string; date: string; cents: number | null; orderId: number | null; href: string };

export async function exceptionsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMoneyExceptions")) === "on";
}

const ny = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : "");

export async function moneyExceptions(today: string): Promise<MoneyException[]> {
  const out: MoneyException[] = [];
  const { orderPath } = await import("@/lib/order-path");
  const books = (tab: string) => `/admin/bookkeeping?tab=${tab}`;

  for (const r of await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.status, ["unknown", "sending", "failed"]))) {
    if (r.status === "sending" && Date.now() - r.createdAt.getTime() < 60 * 60_000) continue; // still being sent
    if (r.status === "failed" && ny(r.createdAt) < addDaysISO(today, -14)) continue; // an old failure is history
    out.push({ kind: "refund", label: r.status === "failed" ? `Refund failed: ${r.error ?? "no reason given"}` : "Refund with no clear answer from the card company: check it there before refunding again", date: ny(r.createdAt), cents: r.amountCents, orderId: r.orderId, href: orderPath(r.orderId) });
  }
  for (const r of await db.select().from(schema.refundRequests).where(inArray(schema.refundRequests.status, ["pending", "failed"])))
    out.push({ kind: "refund_request", label: r.status === "failed" ? `Approved refund request failed: ${r.error ?? ""}` : "Refund request waiting for the Owner", date: ny(r.requestedAt), cents: r.amountCents, orderId: r.orderId, href: books("refunds") });
  for (const c of await db.select().from(schema.bookChargebacks).where(eq(schema.bookChargebacks.status, "open")))
    out.push({ kind: "chargeback", label: `Chargeback open${c.reason ? `: ${c.reason}` : ""}`, date: c.disputeDate, cents: c.amountCents, orderId: c.orderId, href: books("refunds") });
  for (const d of await db.select().from(schema.orderDisputes).where(sql`${schema.orderDisputes.status} NOT IN ('won', 'lost', 'closed', 'warning_closed', 'prevented')`))
    out.push({ kind: "dispute", label: `Card dispute ${d.status}${d.evidenceDueBy ? `, proof due ${ny(d.evidenceDueBy)}` : ""}`, date: ny(d.createdAt), cents: d.amountCents, orderId: d.orderId, href: d.orderId ? orderPath(d.orderId) : books("refunds") });

  const { payoutReconciliation } = await import("@/lib/books-reports");
  for (const p of await payoutReconciliation(addDaysISO(today, -35), addDaysISO(today, -3)))
    if (!p.matched) out.push({ kind: "payout", label: `${p.provider} payout ${p.ref} not matched to a bank deposit${p.differenceCents ? ` (difference ${(p.differenceCents / 100).toFixed(2)})` : ""}`, date: p.date, cents: p.expectedCents, orderId: null, href: books("bank") });

  // Books audit (Dec 4, 2026): the days a deposit may wait is a Books Option (Unmatched Deposit Days; empty = 7, as before)
  const { booksOptionNow } = await import("@/lib/books-options");
  const { parseDays } = await import("@/lib/books-list-parse");
  const lateDays = parseDays(await booksOptionNow("booksDepositLateDays"), 1, 60).days ?? 7;
  for (const l of await db.select().from(schema.bookBankLines).where(and(eq(schema.bookBankLines.status, "unmatched"), lt(schema.bookBankLines.lineDate, addDaysISO(today, -lateDays)), sql`${schema.bookBankLines.amountCents} > 0`)))
    out.push({ kind: "deposit", label: `Bank deposit not matched to the books: ${l.description}`, date: l.lineDate, cents: l.amountCents, orderId: null, href: books("bank") });
  // Books Spec P1-24: lines flagged for the Owner
  const { FLAG_PREFIX } = await import("@/lib/bank-line-tools");
  for (const l of await db.select().from(schema.bookBankLines).where(and(eq(schema.bookBankLines.status, "unmatched"), sql`${schema.bookBankLines.matchNote} LIKE ${`${FLAG_PREFIX}%`}`)))
    out.push({ kind: "flagged", label: `${l.matchNote}: ${l.description}`, date: l.lineDate, cents: l.amountCents, orderId: null, href: books("bank") });

  const { missingOrders } = await import("@/lib/books-missing-orders");
  for (const m of await missingOrders(addDaysISO(today, -35), today))
    out.push({ kind: "books", label: `Money paid (${(m.paidCents / 100).toFixed(2)}) is not the money in the books (${(m.bookedCents / 100).toFixed(2)})`, date: m.made, cents: m.missingCents, orderId: m.orderId, href: orderPath(m.orderId) });

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The daily reconciliation, one row a day: payments booked by way of paying, payouts, bank deposits, difference. */
export async function dailyReconciliation(from: string, to: string) {
  const { entriesBetween, paymentsByMethod, payoutReconciliation } = await import("@/lib/books-reports");
  const byDay = paymentsByMethod(await entriesBetween(from, to), "day");
  const payouts = await payoutReconciliation(from, to);
  const bank = await db.select({ date: schema.bookBankLines.lineDate, cents: schema.bookBankLines.amountCents }).from(schema.bookBankLines).where(and(eq(schema.bookBankLines.account, "bank"), sql`${schema.bookBankLines.lineDate} BETWEEN ${from} AND ${to}`, sql`${schema.bookBankLines.amountCents} > 0`));
  // D5 (built, Abraham's choice): Books Options "Daily Reconciliation Invoices". Empty (today): the three columns above
  // (Website-First). "on" (Complete Rental System 8.1): also invoices issued and invoice payments received each day.
  const withInvoices = (await (await import("@/lib/books-options")).booksOptionNow("booksDailyReconInvoices")) === "on";
  const issued = withInvoices ? await db.select({ date: schema.bookInvoices.issueDate, cents: schema.bookInvoices.amountCents }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "invoice"), sql`${schema.bookInvoices.status} <> 'void'`, sql`${schema.bookInvoices.issueDate} BETWEEN ${from} AND ${to}`)) : [];
  const invPaid = withInvoices ? await db.select({ date: schema.bookEntries.entryDate, kind: schema.bookEntries.kind, cents: schema.bookEntries.amountCents }).from(schema.bookEntries).where(and(sql`${schema.bookEntries.invoiceId} IS NOT NULL`, sql`${schema.bookEntries.entryDate} BETWEEN ${from} AND ${to}`)) : [];
  const days = new Set<string>([...byDay.rows.map((r) => r.period), ...payouts.map((p) => p.date), ...bank.map((b) => b.date), ...issued.map((i) => i.date), ...invPaid.map((i) => i.date)]);
  return [...days].sort().map((d) => {
    const row = byDay.rows.find((r) => r.period === d);
    const p = payouts.filter((x) => x.date === d);
    return {
      day: d,
      bookedCents: row?.netCents ?? 0,
      payoutsCents: p.reduce((t, x) => t + x.expectedCents, 0),
      payoutsUnmatched: p.filter((x) => !x.matched).length,
      bankDepositsCents: bank.filter((b) => b.date === d).reduce((t, b) => t + b.cents, 0),
      ...(withInvoices
        ? {
            invoicesIssuedCents: issued.filter((i) => i.date === d).reduce((t, i) => t + i.cents, 0),
            invoicePaymentsCents: invPaid.filter((i) => i.date === d).reduce((t, i) => t + (i.kind === "refund" ? -i.cents : i.cents), 0),
          }
        : {}),
    };
  });
}
