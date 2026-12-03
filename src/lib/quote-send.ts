import { quoteTotals, usd, type QuoteLine } from "@/lib/quote-calc";

/**
 * Decided item A19 (Abraham, Dec 1, 2026): the calculator's Quote tab is read only (the default). The listed
 * alternative: send the quote to the customer by email (quoteSendOn, All Settings, Bookings, Off). The customer words
 * (quoteSubjectDraft and quoteWordsDraft) stay a draft: nothing is sent until the Owner ticks quoteWordsApproved. Never charges, never makes
 * an order; each one sent is logged.
 */
type St = Record<string, unknown> | null | undefined;
export const quoteSendOn = (st: St) => st?.quoteSendOn === true;
/** The approved customer words, or null (draft: nothing can be sent). */
export function quoteWords(st: St): string | null {
  const w = String(st?.quoteWordsDraft ?? "").trim();
  return st?.quoteWordsApproved === true && w ? w : null;
}
/** The approved email subject (quoteSubjectDraft, approved with the words), or null. */
export function quoteSubject(st: St): string | null {
  const w = String(st?.quoteSubjectDraft ?? "").trim();
  return st?.quoteWordsApproved === true && w ? w : null;
}
/** Why a quote can't be sent now (staff words), or null. */
export function quoteSendRefusal(st: St): string | null {
  if (!quoteSendOn(st)) return "Sending quotes is off (All Settings, Bookings: Send Quotes to Customers).";
  if (!quoteWords(st) || !quoteSubject(st)) return "The quote email words are still a draft. Approve them in All Settings (Customer Words) first.";
  return null;
}
export const QUOTE_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The email body: the Owner's approved words, then one line per item and the totals. */
export function quoteEmailBody(words: string, lines: QuoteLine[], taxPercent: string, taxOff: boolean): string {
  const t = quoteTotals(lines, taxPercent, taxOff);
  const rows = lines.filter((l) => l.qty > 0).map((l) => `${l.qty} x ${l.name}: ${usd(l.unitCents * l.qty)}`);
  const sums = taxOff ? [`Total: ${usd(t.totalWithoutTaxCents)}`] : [`Subtotal: ${usd(t.subtotalCents)}`, `Sales tax (${taxPercent}%): ${usd(t.taxCents)}`, `Total: ${usd(t.totalWithTaxCents)}`];
  return [words, "", ...rows, "", ...sums].join("\n");
}
