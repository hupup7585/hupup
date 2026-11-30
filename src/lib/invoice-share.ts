import * as cw from "@/lib/customer-words";
/**
 * Sending an invoice to the customer: the email carries a link to the customer's own page, where they can view and
 * print it. Wording dictated and approved by Abraham, Nov 15, 2026.
 */
export const INVOICE_EMAIL_APPROVED = true; // the starting value of the Owner setting invoiceEmailOn (Bookkeeping > Settings)

/** Admin handoff Phase 2 (Nov 27, 2026): emailing invoices is an Owner setting now (on, as approved Nov 15, 2026). */
export async function invoiceEmailOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = ((await getSettings()) as { invoiceEmailOn?: unknown }).invoiceEmailOn;
  return v === true || v === "true";
}

/** "INV-1001" or "1001" to "Invoice #1001" (Abraham's wording). */
export const invoiceLabel = (number: string) => `Invoice #${number.replace(/^INV-?/i, "")}`;

/** The invoice email: the Owner's words from Settings > Wording (call loadWords() first), Abraham's approved words to start. */
export const INVOICE_EMAIL_DRAFT = {
  subject: (number: string) => cw.word("invoice.emailSubject", { number: number.replace(/^INV-?/i, "") }),
  body: (number: string, link: string) => cw.word("invoice.emailBody", { number: number.replace(/^INV-?/i, ""), link }),
};
