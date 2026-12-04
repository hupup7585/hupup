import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError } from "@/lib/books";

/**
 * Send an invoice for any order, any time, as often as staff want (Abraham, Nov 29, 2026, 12:19 AM: "I will can send
 * invoices for any customer, anytime, how much I want. Right?"). Owner and Secretary.
 *  - The order's invoice: the newest one that is not void. When there is none, or the order's total changed since and
 *    nothing was paid on it, a new one is made from the booking and issued (the old one is voided, kept on record).
 *  - By email with Abraham's approved words (Nov 15, 2026), when emailing invoices is on (Bookkeeping > Settings).
 *  - Sent by staff during Shabbes or Yom Tov: held, and goes out by itself right after (the Inbox's scheduled send),
 *    with a note on the order.
 *  - Every send is logged on the order: who, when, how, to whom, which invoice.
 * By text: only once Abraham approves the words on Settings, New Plan Words, Invoice by Text (empty to start: no button,
 * nothing texted). Never on Shabbos or Yom Tov (refused; send it after); a number that replied STOP is never texted.
 */
export type InvoiceSend = { number: string; invoiceId: number; how: "email" | "text"; to: string; held: Date | null; sent: boolean };

/** The approved invoice text, or null while it is not approved (no button, nothing texted). */
export async function invoiceTextWords(): Promise<string | null> {
  const { approvedWords } = await import("@/lib/draft-words");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return approvedWords("invoiceText", st)?.message ?? null;
}

/** Books (Abraham, Nov 29, 2026): the invoice by text with the approved words; every send logged on the order. */
export async function sendOrderInvoiceText(orderId: number, userId: number | null, now = new Date()): Promise<InvoiceSend> {
  const words = await invoiceTextWords();
  if (!words) throw new BooksError("The invoice text words are not approved yet (Settings, New Plan Words). Nothing was sent.");
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, (await (await import("@/lib/settings")).getSettings()) as never).locked) throw new BooksError("It is Shabbos or Yom Tov: nothing is texted now. Send it after.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new BooksError("Order not found.");
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const to = (c?.phone ?? "").trim();
  if (!to) throw new BooksError("This customer has no phone number. Add it on the customer page, then send again.");
  const inv = await invoiceForOrder(orderId, userId);
  const number = inv.number ?? String(inv.id);
  const { currentInvoiceLink } = await import("@/lib/invoice-link");
  const link = await currentInvoiceLink(inv.id);
  const body = words.replace(/\{number\}/g, number).replace(/\{link\}/g, link);
  const { sendSms } = await import("@/lib/notify");
  const r = await sendSms(to, body, { kind: "transactional", event: "invoice_text", orderId, customerId: c?.id, userId });
  if (!r.sent) throw new BooksError(r.blocked === "opted_out" ? "This number replied STOP; not texted." : r.error || "Not texted.");
  await db.insert(schema.auditLog).values({ userId, action: "invoice.sent", entityType: "order", entityId: String(orderId), after: { invoiceId: inv.id, number, how: "text", to, held: null, sent: true } });
  return { number, invoiceId: inv.id, how: "text", to, held: null, sent: true };
}

async function invoiceForOrder(orderId: number, userId: number | null) {
  const { docDetail, docFromBooking, issueDoc } = await import("@/lib/invoices");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new BooksError("Order not found.");
  const total = o.totalCents ?? o.subtotalCents;
  const [last] = await db
    .select()
    .from(schema.bookInvoices)
    .where(and(eq(schema.bookInvoices.orderId, orderId), eq(schema.bookInvoices.kind, "invoice"), ne(schema.bookInvoices.status, "void")))
    .orderBy(desc(schema.bookInvoices.id))
    .limit(1);
  if (last) {
    const d = await docDetail(last.id);
    const changed = last.amountCents !== total;
    // Deep check Nov 29 08:58 D7 (T8 completed): an order that changed always gets a new invoice for its new total, also
    // when a payment was recorded on the old invoice itself (T7): that payment moves to the new invoice (the booking's
    // payments on a voided invoice of the same booking count there), so the $50 added after a paid $220 is owed
    if (!changed || !d) {
      if (last.status === "draft") await issueDoc(last.id, userId);
      return last;
    }
    // the order changed and nothing was paid on the old invoice: it is voided (kept on record) and a new one made
    // (the same way Bookkeeping's Void does it)
    await db.update(schema.bookInvoices).set({ status: "void", notes: sql`${"Void: Replaced by a newer invoice: the order changed"} || CASE WHEN COALESCE(${schema.bookInvoices.notes}, '') = '' THEN '' ELSE ${"\n"} || ${schema.bookInvoices.notes} END` }).where(eq(schema.bookInvoices.id, last.id)); // deep check Nov 29 14:58 V18 (U14 rest): earlier notes kept
    const { bookAudit } = await import("@/lib/books");
    await bookAudit(userId, "invoice_voided", "book_invoice", last.id, { reason: "Replaced by a newer invoice: the order changed", orderId });
  }
  // Books audit Dec 2, 2026: the Owner's default payment terms (Bookkeeping > Settings; 0 = due now, as before)
  const { getSettings } = await import("@/lib/settings");
  const doc = await docFromBooking(orderId, "invoice", userId, Number((await getSettings()).invoiceTermsDays) || 0);
  await issueDoc(doc.id, userId);
  return doc;
}

export async function sendOrderInvoice(orderId: number, userId: number | null, now = new Date()): Promise<InvoiceSend> {
  const { invoiceEmailOn, INVOICE_EMAIL_DRAFT } = await import("@/lib/invoice-share");
  await (await import("@/lib/customer-words")).loadWords(); // the Owner's newest words (Settings > Wording)
  if (!(await invoiceEmailOn())) throw new BooksError("Emailing invoices is turned off. The Owner can turn it on in Bookkeeping, Settings.");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new BooksError("Order not found.");
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const to = (c?.email ?? "").trim();
  if (!to) throw new BooksError("This customer has no email address. Add it on the customer page, then send again.");
  const inv = await invoiceForOrder(orderId, userId);
  const number = inv.number ?? String(inv.id);
  const { currentInvoiceLink } = await import("@/lib/invoice-link");
  const subject = INVOICE_EMAIL_DRAFT.subject(number);
  const body = INVOICE_EMAIL_DRAFT.body(number, await currentInvoiceLink(inv.id));
  const { held, sent } = await sendOrHoldInvoiceEmail({ to, subject, body, userId, now, invoiceId: inv.id });
  await db.insert(schema.auditLog).values({ userId, action: "invoice.sent", entityType: "order", entityId: String(orderId), after: { invoiceId: inv.id, number, how: "email", to, held: held?.toISOString() ?? null, sent } });
  return { number, invoiceId: inv.id, how: "email", to, held, sent };
}

/** The sends logged on an order, newest first (who, when, how, to whom, which invoice). */
export async function invoiceSends(orderId: number) {
  const rows = await db
    .select({ at: schema.auditLog.createdAt, userId: schema.auditLog.userId, after: schema.auditLog.after, name: schema.adminUsers.name })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(and(eq(schema.auditLog.action, "invoice.sent"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.id))
    .limit(50);
  return rows.map((r) => ({ at: r.at, by: r.name ?? "Owner", ...(r.after as { number: string; how: string; to: string; held: string | null }) }));
}

/**
 * An invoice email to a customer: sent now, or on Shabbos / Yom Tov kept and sent by itself right after (the Inbox's
 * scheduled send, which never sends then). Used by the order page's Send invoice and Bookkeeping's Email (deep check
 * Nov 30 15:00 C5: Bookkeeping's button sent at once on Shabbos). A failed send throws, so nothing is logged as sent.
 */
export async function sendOrHoldInvoiceEmail(input: { to: string; subject: string; body: string; userId: number | null; now?: Date; invoiceId?: number }): Promise<{ held: Date | null; sent: boolean }> {
  const now = input.now ?? new Date();
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const { getSettings } = await import("@/lib/settings");
  const lock = bookingLock(now, (await getSettings()) as never);
  if (lock.locked) {
    const held = lock.opensAt ?? new Date(now.getTime() + 25 * 3_600_000);
    await db.insert(schema.inboxDrafts).values({ toAddress: input.to, subject: input.subject, body: input.body, userId: input.userId, sendAt: held });
    // deep check Nov 29 14:58 V28: wake the jobs at that time (as held texts do), not up to 3 hours later
    await (await import("@/lib/wake-flags")).armWake("held-texts", held, { earliest: true }).catch(() => undefined);
    return { held, sent: false };
  }
  const { sendEmail } = await import("@/lib/notify");
  // New plan A441 (Books Options "Attach the Document as a PDF", Off = the link only, as today)
  const pdf = input.invoiceId ? await (await import("@/lib/books-doc-pdf")).docPdfAttachment(input.invoiceId).catch(() => null) : null;
  const sent = Boolean((await sendEmail(input.to, input.subject, input.body, pdf ? [pdf] : []))?.sent);
  if (!sent) throw new BooksError("The email could not be sent. Nothing was logged as sent; please try again.");
  return { held: null, sent };
}
