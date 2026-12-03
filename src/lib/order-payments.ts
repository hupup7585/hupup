import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/*
 * Hark for Abraham, Nov 30, 2026, 10:23 PM ET: every approved payment (payment link, phone PhonePay, staff card entry,
 * Sola or Stripe) is saved on the order by itself: the Sola Ref # (xRefNum) or Stripe payment id, the amount, the way
 * (Card (Sola) or Card (Stripe)), the card brand and last 4 when the gateway gave them, the date and time (Eastern) and
 * where it came from. The order page lists them, one line per payment, the same way as a payment staff recorded by hand.
 * Read from the books (each payment is its own entry there, with its reference) and the approved-payment record.
 */
export type OrderPayment = { at: Date; cents: number; way: string; ref: string | null; card: string | null; source: string };

const WAY: Record<string, string> = {
  sola: "Card (Sola)",
  sola_phonepay: "Card (Sola)",
  stripe: "Card (Stripe)",
  card: "Card",
  cash: "Cash",
  check: "Check",
  zelle: "Zelle",
  bank: "Bank transfer",
  other: "Other",
};

export function paymentWay(method: string | null | undefined): string {
  return WAY[method ?? ""] ?? (method ? method.charAt(0).toUpperCase() + method.slice(1) : "Other");
}

type Row = { id: number; amount_cents: number; method: string | null; ref: string | null; check_no: string | null; created_at: Date | string; channel: string | null; card_last4: string | null; card_type: string | null; by_hand: boolean; staff_card: boolean };

/** This order's payments, oldest first (refunds and corrections are not payments: the Refund panel lists refunds). */
export async function orderPayments(orderId: number): Promise<OrderPayment[]> {
  const rows = (
    await db.execute(sql`SELECT e.id, e.amount_cents, e.method, e.ref, e.check_no, e.created_at, o.channel,
        (SELECT a.after->>'cardLast4' FROM audit_log a WHERE a.action = 'payment.approved' AND e.ref IS NOT NULL AND a.after->>'solaRef' = e.ref ORDER BY a.id DESC LIMIT 1) AS card_last4,
        (SELECT a.after->>'cardType' FROM audit_log a WHERE a.action = 'payment.approved' AND e.ref IS NOT NULL AND a.after->>'solaRef' = e.ref ORDER BY a.id DESC LIMIT 1) AS card_type,
        EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'order.payment_recorded' AND a.entity_id = ${String(orderId)} AND (e.ref IS NULL OR a.after->>'solaRef' = e.ref)) AS by_hand,
        EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'order.staff_card_started' AND a.entity_id = ${String(orderId)} AND a.created_at <= e.created_at) AS staff_card
      FROM book_entries e JOIN orders o ON o.id = e.order_id
      WHERE e.order_id = ${orderId} AND e.kind = 'income' AND e.corrects_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM book_entries c WHERE c.corrects_id = e.id)
      ORDER BY e.id`)
  ).rows as Row[];
  return rows.map((r) => {
    const method = r.method ?? "";
    const gateway = Boolean(r.ref) && (method === "sola" || method === "stripe" || method === "sola_phonepay");
    const source = !gateway || r.by_hand ? "Recorded by staff" : method === "stripe" || method === "sola_phonepay" ? "Phone" : r.staff_card || r.channel === "POS" ? "Staff card entry" : r.channel === "WEB" ? "Website" : "Payment link"; // a website order (Dec 1, 2026): paid on the website
    const card = r.card_last4 ? `${r.card_type ? `${r.card_type} ` : ""}ending ${r.card_last4}` : null;
    return { at: new Date(r.created_at), cents: Number(r.amount_cents), way: paymentWay(method), ref: r.ref ?? (r.check_no || null), card, source }; // Website-First p7: a reference recorded by hand (check number box)
  });
}
