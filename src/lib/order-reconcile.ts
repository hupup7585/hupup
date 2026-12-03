import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";

/**
 * LONG LIST item 6 (Dec 3, 2026): a read-only check that every booking adds up. Nothing is changed: each problem is
 * listed so the code that made it can be fixed (never the data by hand).
 *  - the total is the rentals (after any offer) + delivery + sales tax + services;
 *  - money refunded is never more than money paid;
 *  - what the order says is paid (less refunds) is what the books recorded for it.
 */
export type ReconcileOrder = {
  id: number;
  status: string;
  subtotalCents: number;
  deliveryFeeCents: number;
  taxCents: number;
  servicesCents: number;
  totalCents: number | null;
  paidCents: number;
  refundedCents: number;
  booksNetCents: number | null;
};

export type Mismatch = { id: number; check: "total" | "refund" | "books"; expectedCents: number; actualCents: number; note: string };

export function orderMismatches(o: ReconcileOrder): Mismatch[] {
  const out: Mismatch[] = [];
  if (o.totalCents !== null) {
    const parts = o.subtotalCents + o.deliveryFeeCents + o.taxCents + o.servicesCents;
    if (parts !== o.totalCents) out.push({ id: o.id, check: "total", expectedCents: parts, actualCents: o.totalCents, note: `Rentals ${formatMoney(o.subtotalCents)} + delivery ${formatMoney(o.deliveryFeeCents)} + tax ${formatMoney(o.taxCents)} + services ${formatMoney(o.servicesCents)} is ${formatMoney(parts)}, but the total says ${formatMoney(o.totalCents)}.` });
  }
  if (o.refundedCents > o.paidCents) out.push({ id: o.id, check: "refund", expectedCents: o.paidCents, actualCents: o.refundedCents, note: `Refunded ${formatMoney(o.refundedCents)} is more than paid ${formatMoney(o.paidCents)}.` });
  if (o.booksNetCents !== null) {
    const net = o.paidCents - o.refundedCents;
    if (net !== o.booksNetCents) out.push({ id: o.id, check: "books", expectedCents: net, actualCents: o.booksNetCents, note: `The order says ${formatMoney(net)} paid (after refunds); the books have ${formatMoney(o.booksNetCents)} for it.` });
  }
  return out;
}

/** Every booking checked (read only). A booking with nothing paid and nothing in the books is not compared with the books. */
export async function reconcileOrders(): Promise<Mismatch[]> {
  const rows = (
    await db.execute(sql`SELECT o.id, o.status, o.subtotal_cents, o.delivery_fee_cents, o.tax_cents, o.services_cents, o.total_cents, o.paid_cents, o.refunded_cents,
        (SELECT sum(CASE WHEN e.kind = 'refund' THEN -e.amount_cents ELSE e.amount_cents END)::int FROM book_entries e
          WHERE e.order_id = o.id AND e.kind IN ('income', 'deposit', 'refund', 'cancellation_fee')) AS books
      FROM orders o ORDER BY o.id`)
  ).rows as Record<string, unknown>[];
  const num = (v: unknown) => Number(v ?? 0);
  return rows.flatMap((r) =>
    orderMismatches({
      id: num(r.id),
      status: String(r.status),
      subtotalCents: num(r.subtotal_cents),
      deliveryFeeCents: num(r.delivery_fee_cents),
      taxCents: num(r.tax_cents),
      servicesCents: num(r.services_cents),
      totalCents: r.total_cents === null || r.total_cents === undefined ? null : num(r.total_cents),
      paidCents: num(r.paid_cents),
      refundedCents: num(r.refunded_cents),
      // money on the order and nothing in the books at all: the books have $0 for it (B-04)
      booksNetCents: r.books === null || r.books === undefined ? (num(r.paid_cents) - num(r.refunded_cents) > 0 ? 0 : null) : num(r.books),
    }),
  );
}
