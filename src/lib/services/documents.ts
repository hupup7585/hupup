/**
 * Documents service (Complete Rental p5 §3.2, CR-B17; Main proof part 1, Dec 3, 2026). Owns invoices, quotes and
 * statements in the books, the order's invoice link, and the signed copy of each terms acceptance and its changes
 * record. Channels: Admin (Bookkeeping, the order page), the pay page and /paid.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

export { nextNumber, createDoc, docFromBooking, docDetail, listDocs, issueDoc, quoteToInvoice, statement } from "@/lib/invoices";
export { currentInvoiceLink, makeNewInvoiceLink } from "@/lib/invoice-link";
export { acceptancesFor, signedCopyPdf, orderChanges, amendmentPdf } from "@/lib/signed-copy";
