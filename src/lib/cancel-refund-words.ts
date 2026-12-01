/*
 * Decision (Abraham, Nov 30, 2026, 10:05 PM ET): cancel asks to refund. The approved words and the shapes the Admin
 * screens use, in a database-free file so the client box (src/components/staff/RefundQuestion.tsx) builds.
 */
export type CardOffer = { ref: string; provider: "stripe" | "sola"; leftCents: number; last4: string | null; defaultCents: number };
export type RefundOffer = { orderId: number; cards: CardOffer[]; cardCents: number; notRefunded: string[] };
export type RefundMode = "cancel" | "edit";

export const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Abraham's approved words: "Refund $X to the card ending NNNN?" */
export function refundOfferQuestion(cents: number, last4: string | null): string {
  // no card ending known: the words of the Refund panel's own question ("the card on file")
  return last4 ? `Refund ${money(cents)} to the card ending ${last4}?` : `Refund ${money(cents)} to the card on file?`;
}

/** Abraham's approved words: "Paid $X, not refunded"; "Paid $X by cash, not refunded" ("by check"). */
export function notRefundedLine(cents: number, method?: "cash" | "check"): string {
  return method ? `Paid ${money(cents)} by ${method}, not refunded` : `Paid ${money(cents)}, not refunded`;
}
