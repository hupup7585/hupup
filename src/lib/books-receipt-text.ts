/**
 * Books Spec P2-47 (Abraham, Dec 3, 2026): a receipt's text read as a suggestion a person confirms. Books Options,
 * "Receipt Text Suggestion": "" (today) not shown; "on": Bookkeeping, Expenses has a box to paste the text of a receipt
 * (copied from an emailed receipt or a PDF, or from the phone's own copy-text-from-photo); the store, date, total and
 * sales tax it finds are filled into Record an Expense for the person to check and save. Nothing is saved by the
 * suggestion itself and no paid service reads the picture (paid OCR is listed under Costs). Free; the text is read in the browser and never sent.
 */
export { parseReceiptText, findDate, type ReceiptSuggestion } from "@/lib/books-receipt-text-parse";

export async function receiptTextOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksReceiptText")) === "on";
}
