import { csvCell } from "@/lib/csv-cell";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Payments A102, A103, A104 and CR-B68 (Complete Rental System p9; Abraham's approved list, Dec 3, 2026):
 *  - A102 combined billing: one statement of a customer's open balances across all their orders (combinedBillingOn).
 *  - A103 multi-invoice summary: the same statement listing each order's invoice number, total, paid and due.
 *  - A104 monthly billing: the statement for one month of events (monthlyBillingOn), for customers billed monthly.
 * Admin switches, Off by default (today: one order at a time). Staff only: a statement on the Admin page and as a CSV
 * download. Nothing is sent to the customer (no statement message), nothing is charged; payments are recorded on each
 * order as today. A customer-facing title for the statement is draft words (combinedSummaryTitle) until approved.
 *
 * A92 split payment lives here too: one payment taken in several ways (cash and a check, two cards already run in
 * Sola...), each part recorded on the order through the usual Record Payment (splitPaymentOn, Off).
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

export const combinedBillingOn = (s: S) => on(s.combinedBillingOn);
export const monthlyBillingOn = (s: S) => on(s.monthlyBillingOn);
export const splitPaymentOn = (s: S) => on(s.splitPaymentOn);

export type StatementLine = { orderId: number; eventDate: string; status: string; totalCents: number; paidCents: number; dueCents: number; invoiceNumber: string | null };
export type Statement = { customerId: number; customerName: string; month: string | null; lines: StatementLine[]; totalCents: number; paidCents: number; dueCents: number };

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * A customer's statement: every order not cancelled (all open balances, or every order of one month when `month` is
 * "YYYY-MM"). Due is the total less what was paid, never below 0, as the order page counts it.
 */
export async function customerStatement(customerId: number, month: string | null = null): Promise<Statement | null> {
  if (month && !MONTH_RE.test(month)) return null;
  const c = (await db.execute(sql`SELECT id, name FROM customers WHERE id = ${customerId}`)).rows[0] as { id: number; name: string | null } | undefined;
  if (!c) return null;
  const rows = (
    await db.execute(sql`
      SELECT o.id, o.event_date::text AS event_date, o.status, COALESCE(o.total_cents, o.subtotal_cents)::int AS total, o.paid_cents::int AS paid,
        (SELECT number FROM book_invoices b WHERE b.order_id = o.id AND b.kind = 'invoice' AND b.status <> 'void' ORDER BY b.id DESC LIMIT 1) AS inv
      FROM orders o
      WHERE o.customer_id = ${customerId} AND o.status NOT IN ('CANCELLED', 'HOLD_EXPIRED')
        ${month ? sql`AND to_char(o.event_date, 'YYYY-MM') = ${month}` : sql``}
      ORDER BY o.event_date, o.id`)
  ).rows as { id: number; event_date: string; status: string; total: number; paid: number; inv: string | null }[];
  const lines = rows
    .map((r) => ({ orderId: r.id, eventDate: r.event_date, status: r.status, totalCents: Number(r.total), paidCents: Number(r.paid), dueCents: Math.max(0, Number(r.total) - Number(r.paid)), invoiceNumber: r.inv }))
    .filter((l) => month || l.dueCents > 0);
  const sum = (k: "totalCents" | "paidCents" | "dueCents") => lines.reduce((n, l) => n + l[k], 0);
  return { customerId, customerName: c.name ?? "Customer", month, lines, totalCents: sum("totalCents"), paidCents: sum("paidCents"), dueCents: sum("dueCents") };
}

/** The statement as CSV rows (staff download). */
export function statementCsv(st: Statement): string {
  const q = (v: string | number | null) => csvCell(v); // audit: the formula guard every Admin download uses
  const m = (c: number) => (c / 100).toFixed(2);
  const out = [["Order", "Event Day", "Status", "Invoice", "Total", "Paid", "Due"].map(q).join(",")];
  for (const l of st.lines) out.push([l.orderId, l.eventDate, l.status, l.invoiceNumber, m(l.totalCents), m(l.paidCents), m(l.dueCents)].map(q).join(","));
  out.push(["Total", "", "", "", m(st.totalCents), m(st.paidCents), m(st.dueCents)].map(q).join(","));
  return out.join("\n");
}

export type SplitPart = { method: string; cents: number; reference?: string; solaRef?: string };

/** A92: checks a split before anything is recorded (2 to 4 parts, each more than $0, together not above the balance). */
export function checkSplit(parts: SplitPart[], dueCents: number): string | null {
  const live = parts.filter((p) => p.cents > 0);
  if (live.length < 2 || live.length > 4) return "A split payment has 2 to 4 parts.";
  if (live.some((p) => !Number.isInteger(p.cents) || !p.method)) return "Each part needs how it was paid and an amount.";
  // Record Payment refuses the same amount and way twice within 15 seconds (a double click), so a split may not
  // have two parts alike: it would record the first and refuse the second
  const seen = new Set<string>();
  for (const p of live) {
    const k = `${p.method}:${p.cents}`;
    if (seen.has(k)) return "Two parts have the same way and amount. Record them as one part (add them together).";
    seen.add(k);
  }
  const sum = live.reduce((n, p) => n + p.cents, 0);
  if (sum > dueCents) return `The parts add up to $${(sum / 100).toFixed(2)}, more than the $${(dueCents / 100).toFixed(2)} due.`;
  return null;
}
