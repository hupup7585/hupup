import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-4.2-5 (Dec 3, 2026): the customer page's Timeline also lists the customer's orders (made and each status
 * change), Bookkeeping invoices and quotes, emails from the customer, and website inquiries, with the texts, calls and
 * voicemails already there, newest first. Behind customerTimelineOn (default Off = texts, calls and voicemails only,
 * as today). Money amounts only for someone who may see them (showMoney). Read only.
 */
export const customerTimelineOn = (s: Record<string, unknown>) => s.customerTimelineOn === true;
export type TimelineEvent = { at: Date; kind: string; text: string; href?: string };

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

export async function moreTimeline(c: { id: number; phone: string | null; email: string | null }, opts: { showMoney: boolean; /** Audit (Dec 3, 2026): Books documents only for the Owner or someone ticked for Books */ booksOk?: boolean; /** A516: leave out emails the Owner hid from staff (hidesFor(role)) */ hideHidden?: boolean; statusName: (s: string) => string; orderPath: (id: number) => string; orderNumber: (id: number) => string }): Promise<TimelineEvent[]> {
  const out: TimelineEvent[] = [];
  const orders = await db.select({ id: schema.orders.id, createdAt: schema.orders.createdAt, channel: schema.orders.channel }).from(schema.orders).where(eq(schema.orders.customerId, c.id)).limit(200);
  const ids = orders.map((o) => o.id);
  for (const o of orders) out.push({ at: o.createdAt, kind: "Order made", text: `Order number ${opts.orderNumber(o.id)}`, href: opts.orderPath(o.id) });
  if (ids.length) {
    const hist = await db.select().from(schema.orderStatusHistory).where(inArray(schema.orderStatusHistory.orderId, ids)).orderBy(desc(schema.orderStatusHistory.at)).limit(300);
    for (const h of hist) if (h.fromStatus) out.push({ at: h.at, kind: "Order status", text: `Order number ${opts.orderNumber(h.orderId)}: ${opts.statusName(h.toStatus)}${h.reason ? ` (${h.reason})` : ""}`, href: opts.orderPath(h.orderId) });
  }
  const docs = !opts.booksOk ? [] : await db.select({ id: schema.bookInvoices.id, kind: schema.bookInvoices.kind, number: schema.bookInvoices.number, status: schema.bookInvoices.status, amountCents: schema.bookInvoices.amountCents, createdAt: schema.bookInvoices.createdAt, sentAt: schema.bookInvoices.sentAt }).from(schema.bookInvoices).where(eq(schema.bookInvoices.customerId, c.id)).limit(200);
  for (const d of docs) {
    const what = d.kind === "quote" ? "Quote" : d.kind === "credit" || d.kind === "credit_note" ? "Credit note" : "Invoice";
    out.push({ at: d.sentAt ?? d.createdAt, kind: `${what} ${d.sentAt ? "sent" : "made"}`, text: `${d.number ?? `Number ${d.id}`}${opts.showMoney ? ` · ${money(d.amountCents)}` : ""}${d.status === "void" ? " · void" : ""}`, href: `/admin/bookkeeping/invoice/${d.id}` });
  }
  const email = (c.email ?? "").trim().toLowerCase();
  const mails = await db
    .select({ id: schema.inboxEmails.id, at: schema.inboxEmails.receivedAt, subject: schema.inboxEmails.subject })
    .from(schema.inboxEmails)
    .where(and(isNull(schema.inboxEmails.trashedAt), isNull(schema.inboxEmails.spamAt), opts.hideHidden ? isNull(schema.inboxEmails.hiddenAt) : undefined, email ? or(eq(schema.inboxEmails.customerId, c.id), eq(schema.inboxEmails.fromAddress, email)) : eq(schema.inboxEmails.customerId, c.id)))
    .orderBy(desc(schema.inboxEmails.receivedAt))
    .limit(100);
  for (const m of mails) out.push({ at: m.at, kind: "Email from customer", text: m.subject || "(no subject)", href: `/admin/inbox/${m.id}` });
  // A511 (Dec 3, 2026): every email we sent to this customer's address (written by staff, automatic and catalogs; never
  // sign-in codes or backups), with whether it went
  if (email) {
    const R = schema.inboxReplies;
    const sentMails = await db
      .select({ id: R.id, at: R.createdAt, subject: R.subject, sent: R.sent, kind: R.kind })
      .from(R)
      .where(and(sql`lower(${R.toAddress}) = ${email}`, inArray(R.kind, ["sent", "auto", "catalog"])))
      .orderBy(desc(R.createdAt))
      .limit(100);
    for (const m of sentMails) out.push({ at: m.at, kind: m.kind === "auto" ? "Automatic email to customer" : "Email to customer", text: `${m.subject || "(no subject)"}${m.sent ? "" : " · not sent"}`, href: "/admin/inbox/sent" });
  }
  const conds = [eq(schema.websiteInquiries.customerId, c.id)];
  if (c.phone) conds.push(eq(schema.websiteInquiries.phone, c.phone));
  if (email) conds.push(sql`lower(${schema.websiteInquiries.email}) = ${email}`);
  const inq = await db.select({ id: schema.websiteInquiries.id, at: schema.websiteInquiries.createdAt, interest: schema.websiteInquiries.interest, kind: schema.websiteInquiries.kind }).from(schema.websiteInquiries).where(or(...conds)).limit(100);
  for (const q of inq) out.push({ at: q.at, kind: "Website inquiry", text: q.interest || q.kind, href: "/admin/inquiries" });
  return out;
}
