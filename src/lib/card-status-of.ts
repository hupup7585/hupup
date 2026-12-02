/** Card statuses, the pure part (safe in any component): see src/lib/card-status.ts. */
export const CARD_APPROVED = "card_approved";
export type CardStatus = "CARD_APPROVED" | "CARD_DECLINED" | "ORDER_CONFIRMED";

/** Statuses of an order still waiting for its card payment (a phone cart, a payment link, a staff hold). */
export const CARD_WAITING = ["HOLD", "PENDING_PAYMENT", "ON_HOLD"] as const;
const waiting = (s: string) => (CARD_WAITING as readonly string[]).includes(s);

export function cardStatusOf(o: { status: string; paymentResult?: string | null; paidCents?: number | null; solaRefNum?: string | null }): CardStatus | null {
  const paid = o.paidCents ?? 0;
  if (o.paymentResult === CARD_APPROVED && waiting(o.status) && paid <= 0) return "CARD_APPROVED";
  if (o.paymentResult === "declined" && waiting(o.status) && paid <= 0) return "CARD_DECLINED";
  if (o.status === "CONFIRMED" && o.paymentResult === "approved" && Boolean(o.solaRefNum)) return "ORDER_CONFIRMED";
  return null;
}

