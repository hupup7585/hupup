import { sql } from "drizzle-orm";

/**
 * New plan CR-13 (Complete Rental p9 §7, plan item 19, Dec 3, 2026): an order's totals, broken down: subtotal, each fee
 * (delivery and every service), discounts (the offer and each staff discount), taxable subtotal, sales tax, total,
 * deposit, paid, balance and credit. They add up to the cent:
 *   subtotal + fees - discounts + sales tax = total;  total - paid + refund added back = balance;  credit = -balance when below $0.
 * Read only, from the numbers stored on the order (nothing is priced again). Shown in Why This Price (priceTraceOn).
 */
export type TotalBreakdown = {
  subtotalCents: number;
  fees: { label: string; cents: number }[];
  feesCents: number;
  discounts: { label: string; cents: number }[];
  discountsCents: number;
  taxableSubtotalCents: number;
  taxPercent: string | null;
  taxCents: number;
  totalCents: number;
  /** the stored total less the sum above (0 = it adds up) */
  differenceCents: number;
  depositCents: number | null;
  paidCents: number;
  refundAddedBackCents: number;
  balanceCents: number;
  creditCents: number;
  priced: boolean;
};

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

export async function totalBreakdown(exec: Exec, orderId: number): Promise<TotalBreakdown | null> {
  const { pipelineInputFor } = await import("@/lib/price-pipeline");
  const got = await pipelineInputFor(exec, orderId);
  if (!got) return null;
  const { input: i, row } = got;
  const o = (await exec.execute(sql`SELECT tax_exempt, status FROM orders WHERE id = ${orderId}`)).rows[0] as { tax_exempt: boolean | null; status: string };
  const svc = (await exec.execute(sql`SELECT name, amount_cents, taxable FROM order_services WHERE order_id = ${orderId} ORDER BY created_at, id`)).rows as { name: string; amount_cents: number; taxable: boolean }[];
  const priced = row.total_cents !== null;
  const offerOff = i.handPriceCents === null ? Math.max(0, i.offerCents) : 0;
  const rentals = Number(row.subtotal_cents);
  const subtotalCents = rentals + offerOff;
  const fees = [...(priced ? [{ label: "Delivery", cents: i.deliveryCents }] : []), ...svc.filter((s) => Number(s.amount_cents) > 0).map((s) => ({ label: String(s.name), cents: Number(s.amount_cents) }))];
  const staffDiscounts = svc.filter((s) => Number(s.amount_cents) < 0);
  const discounts = [...(offerOff ? [{ label: i.offerNote ?? "Offer", cents: offerOff }] : []), ...staffDiscounts.map((s) => ({ label: String(s.name), cents: -Number(s.amount_cents) }))];
  const sum = (xs: { cents: number }[]) => xs.reduce((n, x) => n + x.cents, 0);
  const feesCents = sum(fees);
  const discountsCents = sum(discounts);
  const taxableServices = svc.filter((s) => s.taxable !== false).reduce((n, s) => n + Number(s.amount_cents), 0);
  const taxableSubtotalCents = !priced || o.tax_exempt ? 0 : Math.max(0, rentals - i.untaxedCents + taxableServices + (i.deliveryTaxed ? i.deliveryCents : 0));
  const taxCents = Number(row.tax_cents ?? 0);
  const totalCents = subtotalCents + feesCents - discountsCents + taxCents;
  const stored = row.total_cents === null ? rentals + Number(row.services_cents ?? 0) : Number(row.total_cents);
  const { balanceDueCents } = await import("@/lib/balance-due");
  const paidCents = Number(row.paid_cents ?? 0);
  const refundAddedBackCents = Number(row.refund_due_again_cents ?? 0);
  const balanceCents = balanceDueCents({ totalCents: row.total_cents === null ? null : Number(row.total_cents), subtotalCents: rentals, paidCents, refundDueAgainCents: refundAddedBackCents });
  const depositCents = i.deposit && priced ? (await import("@/lib/deposit-rules")).depositFor(stored, { depositOn: "yes", depositKind: i.deposit.kind, depositValue: String(i.deposit.value) }) : null;
  return {
    subtotalCents,
    fees,
    feesCents,
    discounts,
    discountsCents,
    taxableSubtotalCents,
    taxPercent: row.tax_percent,
    taxCents,
    totalCents: stored,
    differenceCents: stored - totalCents,
    depositCents,
    paidCents,
    refundAddedBackCents,
    balanceCents,
    creditCents: Math.max(0, -balanceCents),
    priced,
  };
}
