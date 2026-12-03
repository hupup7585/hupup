import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceCustomerLink } from "@/lib/signed-link";

/**
 * Deep check W-04 (Dec 2, 2026): customer invoice links can be taken back and can stop working after a number of days.
 *  - Bookkeeping > Settings "Invoice links stop working after (days)" (invoiceLinkDays): 0 = never (today).
 *  - "Make a New Customer Link" on the invoice: the links sent before stop working.
 *  - An expired link shows the not-found page, as today, until Abraham approves the expired-link words
 *    (invoiceLinkExpiredOn, Off; the words in invoiceLinkExpiredText).
 */
async function settings(): Promise<Record<string, unknown>> {
  const { getSettings } = await import("@/lib/settings");
  return (await getSettings()) as Record<string, unknown>;
}

export async function invoiceLinkDays(): Promise<number> {
  const n = Number(String((await settings()).invoiceLinkDays ?? "0").trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export async function invoiceLinkVersion(id: number): Promise<number> {
  const [r] = await db.select({ v: schema.bookInvoices.linkVersion }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id)).limit(1);
  return r?.v ?? 0;
}

/** The link to send or copy now: this invoice's version, and an end time when Bookkeeping sets days. */
export async function currentInvoiceLink(id: number, now = Date.now()): Promise<string> {
  const days = await invoiceLinkDays();
  return invoiceCustomerLink(id, { version: await invoiceLinkVersion(id), exp: days ? Math.floor(now / 1000) + days * 86_400 : 0 });
}

/** "Make a New Customer Link": every link sent before stops working; logged with who and when. */
export async function makeNewInvoiceLink(id: number, userId: number | null): Promise<number> {
  const v = (await invoiceLinkVersion(id)) + 1;
  await db.update(schema.bookInvoices).set({ linkVersion: v }).where(eq(schema.bookInvoices.id, id));
  await db.insert(schema.auditLog).values({ userId, action: "invoice.new_link", entityType: "book_invoice", entityId: String(id), after: { linkVersion: v, why: "A new customer link was made; the links sent before stop working" } });
  return v;
}

/** The expired-link words, when Abraham has approved them (Off = the not-found page, as today). */
export async function expiredInvoiceWords(): Promise<string | null> {
  const s = await settings();
  const on = s.invoiceLinkExpiredOn === true || s.invoiceLinkExpiredOn === "true" || s.invoiceLinkExpiredOn === "on";
  if (!on) return null;
  const phone = (await import("@/lib/config")).config.hotlineDisplay;
  return String(s.invoiceLinkExpiredText ?? "").replace("{phone}", phone).trim() || null;
}
