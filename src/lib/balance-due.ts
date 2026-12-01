/**
 * Decision 88 / D17 (Abraham, Nov 30, 2026, 9:14 PM ET): the balance due on a booking. A refund staff chose to add back
 * to the balance ("Add Back to Balance Due") is owed again, so balance due and Charge card now collect it; a final
 * refund (the default, as before) is never asked for again. Can be below zero (paid above the total); callers clamp.
 */
export function balanceDueCents(o: { totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null }): number {
  return (o.totalCents ?? o.subtotalCents) + (o.refundDueAgainCents ?? 0) - o.paidCents;
}

export const REFUND_BALANCE_MODES = ["final", "balance"] as const;
export type RefundBalanceMode = (typeof REFUND_BALANCE_MODES)[number];

/** The two choices staff see when refunding a booking that stays booked (Title Case; Abraham let Admin pick, Dec 1). */
export const REFUND_BALANCE_LABEL: Record<RefundBalanceMode, string> = {
  final: "Refund Is Final",
  balance: "Add Back to Balance Due",
};

export const refundBalanceMode = (v: unknown): RefundBalanceMode => (v === "balance" ? "balance" : "final");
