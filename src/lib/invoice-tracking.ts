import { and, eq, gt, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P2-14 (Abraham, Dec 3, 2026): when the customer opens the invoice link we sent, Bookkeeping, Invoices
 * shows "Viewed" with the first and last time. Books Options, "Invoice Tracking": "" (today) nothing is recorded;
 * "views": each opening of the customer's own invoice page is kept in the audit log (at most once an hour per
 * invoice). Nothing the customer sees changes. Bounced emails are not known to the system today (the email service
 * does not report them back), so they are not shown.
 */
export async function trackingOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksInvoiceTracking")) === "views";
}

const HOUR = 60 * 60_000;

/** Called by the customer's invoice page after the link and status checks. Never throws. */
export async function recordView(invoiceId: number, now = new Date()): Promise<boolean> {
  try {
    if (!(await trackingOn())) return false;
    const [recent] = await db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, "books.invoice_viewed"), eq(schema.auditLog.entityId, String(invoiceId)), gt(schema.auditLog.createdAt, new Date(now.getTime() - HOUR))))
      .limit(1);
    if (recent) return false;
    await db.insert(schema.auditLog).values({ userId: null, action: "books.invoice_viewed", entityType: "book_invoice", entityId: String(invoiceId), after: {}, createdAt: now });
    return true;
  } catch {
    return false;
  }
}

export type ViewInfo = { first: Date; last: Date; count: number };

/** First and last view per invoice (only invoices that were opened). */
export async function viewsFor(ids: number[]): Promise<Map<number, ViewInfo>> {
  const out = new Map<number, ViewInfo>();
  if (!ids.length) return out;
  const rows = await db
    .select({ entityId: schema.auditLog.entityId, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "books.invoice_viewed"), inArray(schema.auditLog.entityId, ids.map(String))));
  for (const r of rows) {
    const id = Number(r.entityId);
    const v = out.get(id);
    if (!v) out.set(id, { first: r.at, last: r.at, count: 1 });
    else {
      if (r.at < v.first) v.first = r.at;
      if (r.at > v.last) v.last = r.at;
      v.count++;
    }
  }
  return out;
}

/** The invoice's history for the Admin invoice page: made, sent, viewed, paid, from the audit log. */
export async function timeline(invoiceId: number) {
  const rows = await db
    .select({ action: schema.auditLog.action, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "book_invoice"), eq(schema.auditLog.entityId, String(invoiceId))));
  const NAME: Record<string, string> = { invoice_created: "Made", quote_created: "Made", credit_created: "Made", invoice_issued: "Sent", invoice_viewed: "Viewed by the customer", invoice_status_set: "Status changed", quote_accepted: "Quote accepted" };
  return rows
    .map((r) => ({ at: r.at, what: NAME[r.action.replace(/^books\./, "")] ?? r.action.replace(/^books\./, "").replace(/_/g, " ") }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
