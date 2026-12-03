/** Deep check W-03: the order emails that can be held over Shabbos and Yom Tov (no imports, so Settings can use it). */
export const HOLD_KINDS = {
  receipt: "Payment receipts and order confirmations to customers",
  payLink: "Payment links sent by email",
  latePayment: "Late payment notices",
  orderText: "Order texts sent by email instead (no text consent)",
  ownerOrder: "New order emails to the Owner",
  ownerMoney: "Payment and refund problem emails to the Owner",
} as const;
export type HoldKind = keyof typeof HOLD_KINDS;
export const HOLD_KINDS_DEFAULT = Object.keys(HOLD_KINDS).join("\n");


export function checkHoldKinds(v: unknown): string | null {
  const bad = String(v ?? "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean).filter((x) => !(x in HOLD_KINDS));
  return bad.length ? `Not a kind of email: ${bad.join(", ")}. Use: ${Object.keys(HOLD_KINDS).join(", ")}` : null;
}

