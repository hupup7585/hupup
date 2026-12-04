"use server";
import { orderIdFromParam } from "@/lib/order-path";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { BOOKS_READ_ONLY, BooksError, assertNoCardNumber, canWriteBooks, invoiceSender, parseMoney, requireBooks } from "@/lib/books";
import { createDoc, docFromBooking, issueDoc, makeOnce, quoteToInvoice, setManualStatus, MANUAL_STATUSES, type DocKind, type LineInput } from "@/lib/invoices";
import { todayISO } from "@/lib/dates";

/** Customer billing actions (Bookkeeping spec 3). Every change is in the audit log. */

// Books audit (Dec 3, 2026): every text a Books form sends is checked once here, so no field can store a full card number
const s = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  assertNoCardNumber(v);
  return v;
};
const go = (msg: string, err = false, to = "/admin/bookkeeping?tab=invoices"): never => redirect(`${to}${to.includes("?") ? "&" : "?"}${err ? "err" : "msg"}=${encodeURIComponent(msg)}`);

/** `invoices`: also open to a Secretary while "Secretary May Send Books Invoices" is on (Y48; Off = Books only, today). */
async function run(fn: (userId: number | null) => Promise<string | { msg: string; to: string }>, invoices = false) {
  const sender = invoices ? await invoiceSender() : null;
  const staff = sender ?? (await requireBooks());
  if (!sender && !(await canWriteBooks(staff))) return go(BOOKS_READ_ONLY, true); // Books deep check B-01
  let out: string | { msg: string; to: string };
  try {
    out = await fn(staff.userId);
  } catch (e) {
    if (e instanceof BooksError) return go(e.message, true);
    console.error("invoice action failed", e);
    return go("Something went wrong. Nothing was saved.", true);
  }
  revalidatePath("/admin/bookkeeping");
  return typeof out === "string" ? go(out) : go(out.msg, false, out.to);
}

function money(f: FormData, k: string) {
  const v = s(f, k);
  if (!v) return 0;
  const c = parseMoney(v);
  if (c === null || c < 0) throw new BooksError(`Check the ${k} amount.`);
  return c;
}

export async function createDocAction(f: FormData) {
  return run(async (userId) => {
    const kind = (["invoice", "quote", "credit_note"].includes(s(f, "kind")) ? s(f, "kind") : "invoice") as DocKind;
    const lines: LineInput[] = [];
    for (let i = 0; i < 8; i++) {
      const description = s(f, `desc${i}`);
      const price = s(f, `price${i}`);
      if (!description && !price) continue;
      const unit = parseMoney(price || "0");
      if (unit === null) throw new BooksError(`Check the price on line ${i + 1}.`);
      lines.push({ description, qty: Number(s(f, `qty${i}`) || 1), unitCents: unit });
    }
    const doc = await createDoc(
      {
        kind,
        customerName: s(f, "customerName"),
        customerEmail: s(f, "customerEmail") || null,
        customerPhone: s(f, "customerPhone") || null,
        billingAddress: s(f, "billingAddress") || null,
        orderId: s(f, "orderId") ? orderIdFromParam(s(f, "orderId")) || null : null, // T6: the booking number typed
        issueDate: s(f, "issueDate") || todayISO(),
        termsDays: kind === "quote" && s(f, "quoteDays") ? Number(s(f, "quoteDays")) : s(f, "termsDays") ? Number(s(f, "termsDays")) : 0, // checked in createDoc (0 to 365); A420: a quote's own days while that Books Option is set
        lines,
        discountCents: money(f, "discount"),
        taxCents: money(f, "tax"),
        depositRequiredCents: money(f, "deposit"),
        taxExempt: s(f, "taxExempt") === "on",
        exemptCertNo: s(f, "exemptCertNo") || null,
        notes: s(f, "notes") || null,
        relatedInvoiceId: s(f, "relatedInvoiceId") ? Number(s(f, "relatedInvoiceId")) : null,
        issue: s(f, "issue") === "on",
      },
      userId,
    );
    return { msg: `${doc.number} saved${doc.status === "open" ? " and issued" : " as a draft"}.`, to: `/admin/bookkeeping/invoice/${doc.id}` };
  }, s(f, "kind") !== "credit_note"); // Y48: a credit note stays Books only
}

export async function fromBookingAction(f: FormData) {
  return run(async (userId) => {
    const kind = s(f, "kind") === "quote" ? "quote" : "invoice";
    const orderId = orderIdFromParam(s(f, "orderId"));
    // Deep check Nov 30 17:58 D20: a booking already invoiced (not voided) is not invoiced again here: both invoices
    // would count the booking's payments and an unpaid booking would be owed twice in "Customers owe"
    if (kind === "invoice") {
      const { db, schema } = await import("@/lib/db");
      const { and, eq, ne } = await import("drizzle-orm");
      const [has] = await db.select({ number: schema.bookInvoices.number }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.orderId, orderId), eq(schema.bookInvoices.kind, "invoice"), ne(schema.bookInvoices.status, "void"))).limit(1);
      if (has) throw new BooksError(`Booking number ${s(f, "orderId")} already has invoice ${has.number ?? "(draft)"}. Open it, or void it first.`);
    }
    // A24: pressed twice made two drafts from the same booking
    const doc = await makeOnce(`from-booking:${orderId}:${kind}`, 15, userId, () => docFromBooking(orderId, kind, userId, Number((kind === "quote" && s(f, "quoteDays")) || s(f, "termsDays") || 0)));
    return { msg: `${doc.number} drafted from booking number ${s(f, "orderId")}. Check it, then issue it.`, to: `/admin/bookkeeping/invoice/${doc.id}` };
  }, true);
}

export async function issueDocAction(f: FormData) {
  return run(async (userId) => {
    await issueDoc(Number(s(f, "id")), userId);
    return { msg: "Issued.", to: `/admin/bookkeeping/invoice/${s(f, "id")}` };
  }, true);
}

/** Books deep check B-27: a late fee on an overdue invoice, as a new draft invoice, only when pressed. */
export async function addLateFeeAction(f: FormData) {
  return run(async (userId) => {
    const inv = await (await import("@/lib/invoices")).addLateFee(Number(s(f, "id")), userId);
    return { msg: "Late fee drafted. Check it, then issue it.", to: `/admin/bookkeeping/invoice/${inv.id}` };
  });
}

export async function manualStatusAction(f: FormData) {
  return run(async (userId) => {
    const st = s(f, "status");
    await setManualStatus(Number(s(f, "id")), (MANUAL_STATUSES as readonly string[]).includes(st) ? (st as (typeof MANUAL_STATUSES)[number]) : null, s(f, "reason"), userId);
    return { msg: "Status saved.", to: `/admin/bookkeeping/invoice/${s(f, "id")}` };
  });
}

export async function quoteToInvoiceAction(f: FormData) {
  return run(async (userId) => {
    const inv = await quoteToInvoice(Number(s(f, "id")), userId);
    return { msg: `${inv.number} drafted from the quote.`, to: `/admin/bookkeeping/invoice/${inv.id}` };
  }, true);
}

/** Email the customer a link to their own printable invoice page (off until Abraham approves the wording). */
export async function emailDocAction(f: FormData) {
  const id = Number(s(f, "id"));
  return run(async (userId) => {
    const { INVOICE_EMAIL_DRAFT, invoiceEmailOn } = await import("@/lib/invoice-share");
    await (await import("@/lib/customer-words")).loadWords(); // the Owner's newest words (Settings > Wording)
    if (!(await invoiceEmailOn())) throw new BooksError("Emailing invoices is turned off. The Owner can turn it on in Bookkeeping, Settings, Refunds and invoice emails.");
    const { docDetail } = await import("@/lib/invoices");
    const d = await docDetail(id);
    if (!d?.doc.customerEmail) throw new BooksError("This invoice has no customer email.");
    if (d.doc.status === "draft" || d.doc.status === "void") throw new BooksError("Issue the invoice first.");
    const { currentInvoiceLink } = await import("@/lib/invoice-link");
    const num = d.doc.number ?? String(d.doc.id);
    // Deep check Nov 30 15:00 C5: on Shabbos / Yom Tov kept and sent by itself right after, as the order page's Send invoice
    const { sendOrHoldInvoiceEmail } = await import("@/lib/invoice-send");
    const r = await sendOrHoldInvoiceEmail({ to: d.doc.customerEmail, subject: INVOICE_EMAIL_DRAFT.subject(num), body: INVOICE_EMAIL_DRAFT.body(num, await currentInvoiceLink(d.doc.id)), userId, invoiceId: d.doc.id });
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.auditLog).values({ userId, action: "invoice.emailed", entityType: "book_invoice", entityId: String(id), after: { to: d.doc.customerEmail, sent: r.sent, held: r.held?.toISOString() ?? null } });
    const when = r.held?.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", hour: "numeric", minute: "2-digit" });
    return { msg: r.held ? `It is Shabbos or Yom Tov: invoice ${num} goes to ${d.doc.customerEmail} by itself ${when}.` : `Emailed to ${d.doc.customerEmail}.`, to: `/admin/bookkeeping/invoice/${id}` };
  }, true);
}

/** Deep check W-04: "Make a New Customer Link": the links sent before for this invoice stop working (logged). */
export async function newInvoiceLinkAction(f: FormData) {
  const id = Number(s(f, "id"));
  return run(async (userId) => {
    const { makeNewInvoiceLink } = await import("@/lib/invoice-link");
    await makeNewInvoiceLink(id, userId);
    return { msg: "A new customer link was made. The links sent before no longer open this invoice.", to: `/admin/bookkeeping/invoice/${id}` };
  });
}

/** Books Spec P2-12: an issued invoice's payment milestones (Admin only; empty clears them). */
export async function saveMilestonesAction(f: FormData) {
  return run(async (userId) => {
    const M = await import("@/lib/books-milestones");
    if (!(await M.milestonesOn())) throw new BooksError("Payment Milestones is off in Books Options.");
    const id = Number(s(f, "id"));
    const list = await M.saveMilestones(id, s(f, "milestones"), userId);
    return { msg: list.length ? `Milestones saved: ${list.length} dates.` : "Milestones cleared.", to: `/admin/bookkeeping/invoice/${id}` };
  });
}
