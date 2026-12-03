import { formatMoney } from "@/lib/money";

/**
 * Batch 4 item 2 (Abraham, Nov 25, 2026): one way to show what an order costs and what was paid, everywhere in Admin.
 * The grand total (rentals, delivery and tax), then: "Paid in full", "Not paid · card declined", "Not paid", or
 * "Paid $X · $Y due".
 */
export function payState(o: { totalCents?: number | null; subtotalCents: number; paidCents: number; paymentResult?: string | null }, opts: { cardApprovedShowPaid?: boolean; declinedZero?: boolean; cardApprovedCountsPaid?: boolean } = {}) {
  const total = o.totalCents ?? o.subtotalCents;
  const paid = o.paidCents ?? 0;
  // Y38 (Dec 3, 2026): the Owner's switch, Off by default: Card Approved counts as paid in the balance shown (display
  // only; nothing is recorded or charged)
  if (opts.cardApprovedCountsPaid && paid <= 0 && o.paymentResult === "card_approved" && total > 0) {
    const state = "Paid (Card Approved)";
    return { total, paid: total, due: 0, state, declined: false, label: `Total ${formatMoney(total)} · ${state}` };
  }
  const due = Math.max(0, total - paid);
  let state: string;
  if (total > 0 && paid >= total) state = "Paid in full";
  // PA-13 (Dec 2, 2026): declinedLineStyle "zero" shows the amount paid ($0) on a declined card; default as today
  else if (paid <= 0 && o.paymentResult === "declined") state = opts.declinedZero ? `Paid ${formatMoney(0)} · card declined` : "Not paid · card declined";
  // Card statuses (Dec 2, 2026): Sola said approved, the sale is not in Sola's records yet (nothing counted until it is)
  else if (paid <= 0 && o.paymentResult === "card_approved") state = opts.cardApprovedShowPaid ? "Paid (Card Approved)" : "Card approved · waiting for Sola"; // Admin setting, Off by default (open question for Abraham)
  else if (paid <= 0) state = "Not paid";
  else state = `Paid ${formatMoney(paid)} · ${formatMoney(due)} due`;
  return { total, paid, due, state, declined: paid <= 0 && o.paymentResult === "declined", label: `Total ${formatMoney(total)} · ${state}` };
}

/**
 * Payments open question PA-13 (Dec 2, 2026): the staff screens' payment line options. cardApprovedShowPaid (Off) with
 * cardApprovedShowPaidWho "everyone" (default: every staff member who sees the line) or "owner" (the Owner only), and
 * declinedLineStyle "today" (default: "Not paid · card declined") or "zero" ("Paid $0 · card declined").
 */
export function payStateOpts(s: Record<string, unknown>, role: string | null | undefined): { cardApprovedShowPaid: boolean; declinedZero: boolean; cardApprovedCountsPaid?: boolean } {
  const show = s.cardApprovedShowPaid === true && (s.cardApprovedShowPaidWho !== "owner" || role === "owner");
  // Y38: Owner only, Off by default (the key is left out when Off, so the options are exactly today's)
  const counts = s.cardApprovedCountsPaid === true && role === "owner";
  return { cardApprovedShowPaid: show, declinedZero: s.declinedLineStyle === "zero", ...(counts ? { cardApprovedCountsPaid: true } : {}) };
}

