"use server";
import { orderIdFromParam } from "@/lib/order-path";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne, sql, type AnyColumn } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { saveSetting } from "@/lib/settings";
import { getSettings } from "@/lib/settings";
import {
  BooksError,
  addEntry,
  assertNoCardNumber,
  autoMatch,
  invoicePaidCents,
  bookMethod,
  paidByNote,
  bookAudit,
  isoDate,
  isLocked,
  nextRecurring,
  parseMoney,
  parseStatementCsv,
  requireBooks,
  canWriteBooks,
  BOOKS_READ_ONLY,
  reverseEntry,
  type EntryKind,
} from "@/lib/books";

/** Bookkeeping actions (Abraham T): Owner only (or a user given the bookkeeping permission). Every change is audited. */

// Books audit (Dec 3, 2026): every text a Books form sends is checked once here, so no field can store a full card number
const s = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  assertNoCardNumber(v);
  return v;
};
const n = (f: FormData, k: string) => (s(f, k) ? Number(s(f, k)) : null);
/** Deep check Nov 29 T6: the booking number people type (1234 = id 234), never saved as the database id. */
const bookingId = (f: FormData) => (s(f, "orderId") ? orderIdFromParam(s(f, "orderId")) || null : null);
const back = (tab: string, msg: string, err = false): never => redirect(`/admin/bookkeeping?tab=${tab}&${err ? "err" : "msg"}=${encodeURIComponent(msg)}`);

async function run(tab: string, fn: (userId: number | null) => Promise<string>) {
  const staff = await requireBooks();
  // Books deep check B-01: someone with Books open but not "add and correct entries" sees, never changes
  if (!(await canWriteBooks(staff))) return back(tab, BOOKS_READ_ONLY, true);
  let msg: string;
  try {
    msg = await fn(staff.userId);
  } catch (e) {
    if (e instanceof BooksError) return back(tab, e.message, true);
    const m = e instanceof Error ? e.message : String(e);
    if (/locked|never deleted|never edited/i.test(m)) return back(tab, m.replace(/^.*?: /, ""), true);
    console.error("bookkeeping action failed", e);
    return back(tab, "Something went wrong. Nothing was saved.", true);
  }
  revalidatePath("/admin/bookkeeping");
  return back(tab, msg);
}

const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_FILE = 4 * 1024 * 1024;

/** Receipt or certificate upload (optional). Stored privately in the database. */
async function saveFile(f: FormData, key: string, userId: number | null): Promise<number | null> {
  const file = f.get(key);
  if (!(file instanceof File) || file.size === 0) return null;
  if (!FILE_TYPES.includes(file.type)) throw new BooksError("Receipts must be a PDF or a photo (JPEG, PNG, WebP or HEIC).");
  if (file.size > MAX_FILE) throw new BooksError("That file is over 4 MB. Please use a smaller photo or PDF.");
  // Books audit (Dec 3, 2026): checked by its first bytes, not the type the browser says, and saved with the real type
  const data = Buffer.from(await file.arrayBuffer());
  const real = (await import("@/lib/tax-exempt")).fileKindFromBytes(data);
  if (!real) throw new BooksError("Receipts must be a PDF or a photo (JPEG, PNG, WebP or HEIC).");
  const refused = await (await import("@/lib/upload-screen")).screenUpload(data, "Books receipt"); // WF-75
  if (refused) throw new BooksError(refused);
  const [row] = await db
    .insert(schema.bookFiles)
    .values({ name: file.name.slice(0, 200) || "receipt", contentType: real, sizeBytes: file.size, data, createdBy: userId })
    .returning({ id: schema.bookFiles.id });
  await bookAudit(userId, "file_uploaded", "book_file", row.id, { name: file.name, size: file.size, type: file.type });
  return row.id;
}

function money(f: FormData, k: string, label = "amount") {
  const c = parseMoney(s(f, k));
  if (c === null || c <= 0) throw new BooksError(`Enter the ${label}, for example 125.00.`);
  return c;
}
// Books audit Dec 2, 2026: a negative tax, tip or delivery was saved (a minus tax lowered the sales tax report)
const optMoney = (f: FormData, k: string) => {
  if (!s(f, k)) return 0;
  const c = parseMoney(s(f, k));
  if (c === null || c < 0) throw new BooksError(`Check the ${k} amount.`);
  return c;
};
const date = (f: FormData, k: string, label = "date") => isoDate(s(f, k)) ?? (() => { throw new BooksError(`Enter the ${label}.`); })();
/** Item 59 follow-up: the method chosen, as booked (General settings > Payment Methods; nothing set = as before). */
async function chosenMethod(f: FormData, fallback: string, booking = false) {
  const { parseMethods } = await import("@/lib/payment-methods");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const m = bookMethod(s(f, "method") || fallback, parseMethods(st.paymentMethodList as never), booking, { bank: (await import("@/lib/offline-payments")).bankTransferOn(st) });
  if (!m) throw new BooksError("Choose how it was paid from the list.");
  return m;
}

/** Any ledger entry: income (cash, check, Zelle, other), deposit, refund, cancellation fee, expense, processor fee, staff/contractor payment. */
export async function addEntryAction(f: FormData) {
  const tab = s(f, "tab") || "income";
  return run(tab, async (userId) => {
    // BK-05: the Owner's own type is booked as Income or Expense with its name as the category
    const picked = await (await import("@/lib/books-options")).resolveEntryKind(s(f, "kind"), s(f, "category") || null);
    const kind = picked.kind as EntryKind;
    const amountCents = money(f, "amount");
    const taxCents = optMoney(f, "tax");
    const tipCents = optMoney(f, "tip");
    const deliveryCents = optMoney(f, "delivery");
    if (taxCents + tipCents + deliveryCents > amountCents) throw new BooksError("Tax, tip and delivery can't add up to more than the amount.");
    // LONG LIST item 2 (Dec 3, 2026): a tax exempt sale has no sales tax
    if (taxCents > 0 && s(f, "taxExempt") === "on") throw new BooksError("A tax exempt sale has no sales tax. Leave the tax empty, or untick Tax Exempt.");
    const fileId = await saveFile(f, "file", userId);
    const how = await chosenMethod(f, "");
    const row = await addEntry(
      {
        entryDate: date(f, "date"),
        kind,
        category: picked.category,
        amountCents,
        taxCents,
        tipCents,
        deliveryCents,
        rentalCents: kind === "income" && bookingId(f) ? amountCents - taxCents - tipCents - deliveryCents : 0,
        method: how.method || null,
        checkNo: s(f, "checkNo") || null,
        party: s(f, "party") || null,
        personName: s(f, "personName") || null,
        orderId: bookingId(f),
        invoiceId: n(f, "invoiceId"),
        location: await (await import("@/lib/books-locations")).locationFromForm(s(f, "location")), // Q18
        billId: n(f, "billId"),
        productId: n(f, "productId"),
        projectId: n(f, "projectId"),
        county: s(f, "county") || null,
        taxExempt: s(f, "taxExempt") === "on",
        notes: paidByNote(s(f, "notes") || null, how.name),
        fileId,
      },
      userId,
    );
    return `Saved entry number ${row.id}.`;
  });
}

export async function reverseEntryAction(f: FormData) {
  return run(s(f, "tab") || "ledger", async (userId) => {
    // Books deep check B-22: the original date, only with that option on (else today, as before); a locked month is refused
    let when: string | undefined;
    if (s(f, "when") === "original") {
      const { booksOption } = await import("@/lib/books-options");
      if (booksOption((await getSettings()) as unknown as Record<string, unknown>, "booksCorrectionDate") === "choose") {
        const [o] = await db.select({ d: schema.bookEntries.entryDate }).from(schema.bookEntries).where(eq(schema.bookEntries.id, Number(s(f, "id"))));
        if (o) when = o.d;
      }
    }
    const r = await reverseEntry(Number(s(f, "id")), s(f, "reason"), userId, when);
    return `Correction number ${r.id} added. The original entry is kept.`;
  });
}

/* ---- invoices ---- */

export async function addInvoiceAction(f: FormData) {
  return run("invoices", async (userId) => {
    const customerName = s(f, "customerName");
    if (!customerName) throw new BooksError("Enter who the invoice is for.");
    assertNoCardNumber(customerName, s(f, "notes"), s(f, "exemptCertNo"));
    const taxExempt = s(f, "taxExempt") === "on";
    const exemptFileId = await saveFile(f, "file", userId);
    if (taxExempt && !s(f, "exemptCertNo") && !exemptFileId) throw new BooksError("For a tax-exempt customer, enter the certificate number or attach the certificate.");
    const [inv] = await db
      .insert(schema.bookInvoices)
      .values({
        customerName,
        orderId: bookingId(f),
        issueDate: date(f, "issueDate", "invoice date"),
        dueDate: date(f, "dueDate", "due date"),
        amountCents: money(f, "amount"),
        taxExempt,
        exemptCertNo: s(f, "exemptCertNo") || null,
        exemptFileId,
        notes: s(f, "notes") || null,
        createdBy: userId,
      })
      .returning();
    await bookAudit(userId, "invoice_added", "book_invoice", inv.id, { ...inv });
    return `Invoice number ${inv.id} saved.`;
  });
}

/**
 * Deep check Nov 30 06:00 A4: the same payment on the same invoice or bill within 15 seconds is a double press (the
 * Bookkeeping Save buttons do not grey out). The same rule and words as Record payment on the order page (M54, Z2).
 */
async function claimOnce<T>(key: string, what: { cents: string; method: string }, userId: number | null, save: () => Promise<T>): Promise<T> {
  // Books deep check B-19 (Dec 3, 2026): the claim is in action_claims (the activity log is never deleted from)
  const { claimKey, releaseClaim } = await import("@/lib/action-claims");
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
    return claimKey(tx, `books.payment:${key}:${what.cents}:${what.method}`, 15);
  });
  if (!claimed) throw new BooksError("This payment was just recorded (the button was pressed twice). If there really was a second payment of the same amount, wait 15 seconds and record it again.");
  try {
    const out = await save();
    await db.insert(schema.auditLog).values({ userId, action: "books.payment_claim", entityType: "book", entityId: key, after: what });
    return out;
  } catch (e) {
    await releaseClaim(claimed); // refused (e.g. a wrong tax amount): a corrected retry is not a double press
    throw e;
  }
}

/** Website-First p7 (Admin switch offlineReferenceRequired, "never" = today): the check number box is the reference. */
async function offlineReferenceCheck(f: FormData, method: string) {
  const off = await import("@/lib/offline-payments");
  if (!off.cleanReference(s(f, "checkNo")) && off.referenceNeeded((await getSettings()) as unknown as Record<string, unknown>, method)) throw new BooksError(off.REFERENCE_MISSING);
}

export async function payInvoiceAction(f: FormData) {
  return run("invoices", async (userId) => {
    const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, Number(s(f, "invoiceId"))));
    if (!inv) throw new BooksError("Invoice not found.");
    // Deep check A11 (Nov 27, 2026): a payment only on an issued invoice (never a void one, a draft, a quote or a credit note)
    if (inv.kind !== "invoice") throw new BooksError(`This is a ${inv.kind === "quote" ? "quote" : "credit note"}, not an invoice. Payments are recorded on an invoice.`);
    if (inv.status !== "open") throw new BooksError(inv.status === "void" ? "This invoice was voided. A payment can't be recorded on it." : "Issue the invoice first, then record the payment.");
    // Deep check Nov 29 03:00 T7: an invoice made from a booking: the payment is the booking's payment (the order's paid
    // amount and status, as Record payment on the order page), booked once in Books and shown on this invoice; before,
    // the booking stayed unpaid and the hold job could cancel it and free its items
    if (inv.orderId) {
      const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, inv.orderId));
      if (o) {
        const cents = money(f, "amount");
        const how = await chosenMethod(f, "check", true);
        await offlineReferenceCheck(f, how.method);
        const ref = `invoice-${inv.id}-${Date.now().toString(36)}`; // never a long run of digits (the card-number guard)
        // Deep check Nov 30 03:00 Z2: "Record payment" pressed twice recorded the booking's payment twice (each click its
        // own ref). The same locked 15-second claim as Record payment on the order page (M54), shared with it.
        // Item 59 follow-up: as "Record a payment" on the order page (General settings > Payment Methods); a books
        // method that page does not have (card, Stripe, bank) is "other", as before
        const payMethod = how.method;
        // Deep check Nov 30 11:58 B13: the form is checked before the claim, and a refused save lets the claim go, so a
        // corrected retry is never told "pressed twice" (as claimOnce does for the other invoices)
        const bookDate = date(f, "date");
        // Books deep check B-19: the claim is in action_claims; the order page's own claims (in the activity log) are
        // still seen, and a recorded payment writes its claim line there so the order page sees it too
        const { claimKey, releaseClaim } = await import("@/lib/action-claims");
        const claimed = await db.transaction(async (tx) => {
          await tx.execute(sql`SELECT id FROM orders WHERE id = ${o.id} FOR UPDATE`);
          const recent = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.payment_claim' AND entity_type = 'order' AND entity_id = ${String(o.id)} AND after->>'cents' = ${String(cents)} AND after->>'method' = ${payMethod} AND created_at > now() - interval '15 seconds' LIMIT 1`);
          if (recent.rows.length) return null;
          return claimKey(tx, `order.payment:${o.id}:${cents}:${payMethod}`, 15);
        });
        if (!claimed) throw new BooksError("This payment was just recorded (the button was pressed twice). If there really was a second payment of the same amount, wait 15 seconds and record it again.");
        const { markPaid } = await import("@/lib/orders");
        try {
          await markPaid(o.id, cents, payMethod, ref, { bookDate, book: { invoiceId: inv.id, checkNo: s(f, "checkNo") || null, party: inv.customerName, notes: paidByNote(s(f, "notes") || null, how.name), userId } });
        } catch (e) {
          await releaseClaim(claimed).catch(() => undefined);
          throw e;
        }
        await db.insert(schema.auditLog).values({ userId, action: "order.payment_claim", entityType: "order", entityId: String(o.id), after: { cents: String(cents), method: payMethod, invoiceId: inv.id } });
        const [e] = await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, o.id), eq(schema.bookEntries.ref, ref)));
        // Website-First p5 (Admin switch offlineAwaitingReview, Off = today): recorded by anyone but the Owner, it waits
        // for the Owner's review (a mark only, as on the order page)
        const off = await import("@/lib/offline-payments");
        const offSt = (await getSettings()) as unknown as Record<string, unknown>;
        const who = off.needsReview(offSt, "staff", payMethod) ? await (await import("@/lib/auth")).currentStaff() : null; // only read with the switch On
        const review = Boolean(who) && off.needsReview(offSt, who?.role, payMethod);
        const offRef = off.cleanReference(s(f, "checkNo"));
        await db.insert(schema.auditLog).values({ userId, action: "order.payment_recorded", entityType: "order", entityId: String(o.id), after: { cents, method: payMethod, invoiceId: inv.id, ...(how.name ? { methodName: how.name } : {}), ...(offRef ? { reference: offRef } : {}), ...(review ? { awaitingReview: true, by: who?.name ?? null } : {}) } });
        return `Payment${e ? ` number ${e.id}` : ""} recorded on invoice number ${inv.id} and on its booking.`;
      }
    }
    const paid = money(f, "amount");
    // Deep check Nov 30 06:00 A3: the invoice form has no tax box, so the payment was booked with no sales tax and the
    // sales tax report counted it as a tax-exempt sale. A taxable invoice's payment carries its share of the invoice's
    // tax (never more than the tax still unpaid), unless a tax amount is given.
    let taxCents = optMoney(f, "tax");
    if (!s(f, "tax") && !inv.taxExempt && inv.taxCents > 0 && inv.amountCents > 0) {
      const [t] = await db.select({ t: sql<number>`COALESCE(SUM(${schema.bookEntries.taxCents}), 0)::int` }).from(schema.bookEntries).where(and(eq(schema.bookEntries.invoiceId, inv.id), eq(schema.bookEntries.kind, "income")));
      const left = Math.max(0, inv.taxCents - Number(t?.t ?? 0));
      taxCents = Math.min(left, Math.round((inv.taxCents * Math.min(paid, inv.amountCents)) / inv.amountCents));
    }
    // Deep check Nov 30 06:00 A4: Save pressed twice recorded the payment twice (Z2 covered invoices from a booking only)
    const how = await chosenMethod(f, "check");
    await offlineReferenceCheck(f, how.method);
    const row = await claimOnce(`invoice-pay:${inv.id}`, { cents: String(paid), method: s(f, "method") || "check" }, userId, () => addEntry(
      {
        entryDate: date(f, "date"),
        kind: "income",
        category: "Invoices",
        amountCents: paid,
        taxCents,
        method: how.method,
        checkNo: s(f, "checkNo") || null,
        party: inv.customerName,
        invoiceId: inv.id,
        orderId: inv.orderId,
        taxExempt: inv.taxExempt,
        notes: paidByNote(s(f, "notes") || null, how.name),
      },
      userId,
    ));
    return `Payment number ${row.id} recorded on invoice number ${inv.id}.`;
  });
}

/** "Void: reason", then the notes the invoice or bill already had (deep check Nov 29 U14). */
function voidNotes(col: AnyColumn, reason: string) {
  return sql`${`Void: ${reason}`} || CASE WHEN COALESCE(${col}, '') = '' THEN '' ELSE ${"\n"} || ${col} END`;
}

export async function voidInvoiceAction(f: FormData) {
  return run("invoices", async (userId) => {
    const id = Number(s(f, "id"));
    if (!s(f, "reason")) throw new BooksError("Say why the invoice is being voided.");
    // Deep check Nov 30 15:00 C17: an invoice with an issued credit note is not voided on its own (the customer
    // statement kept the credit and ended below zero): the credit notes are voided first
    const credits = await db.select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "credit_note"), eq(schema.bookInvoices.relatedInvoiceId, id), eq(schema.bookInvoices.status, "open")));
    if (credits.length) throw new BooksError(`This invoice has ${credits.length === 1 ? "a credit note" : `${credits.length} credit notes`} (${credits.map((c) => c.number ?? `number ${c.id}`).join(", ")}). Void ${credits.length === 1 ? "it" : "them"} first, then the invoice.`);
    // Books audit Dec 2, 2026: an invoice (not from a booking) with money still paid on it is not voided on its own: the
    // payment stayed in the books but left the customer's statement. A booking's invoice is fine (its payments move to
    // the booking's next invoice, D7).
    const [inv] = await db.select({ orderId: schema.bookInvoices.orderId }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id));
    if (inv && inv.orderId == null) {
      const paid = (await invoicePaidCents([id])).get(id) ?? 0;
      if (paid > 0) throw new BooksError(`This invoice has payments on it (${formatMoney(paid)}). Correct them, or record the refund, first, then void the invoice.`);
    }
    // Deep check Nov 29 U14: the earlier notes are kept under the VOID line (they were overwritten and lost)
    // Deep check Nov 29 08:58 D24: only an invoice that exists and is not void already (a second void added a second line)
    const done = await db.update(schema.bookInvoices).set({ status: "void", notes: voidNotes(schema.bookInvoices.notes, s(f, "reason")) }).where(and(eq(schema.bookInvoices.id, id), ne(schema.bookInvoices.status, "void"))).returning({ id: schema.bookInvoices.id });
    if (!done.length) throw new BooksError("That invoice was not found, or it is already void.");
    await bookAudit(userId, "invoice_voided", "book_invoice", id, { reason: s(f, "reason") });
    return `Invoice number ${id} voided (kept on record).`;
  });
}

/* ---- bills and recurring ---- */

export async function addBillAction(f: FormData) {
  return run("bills", async (userId) => {
    const vendor = s(f, "vendor");
    if (!vendor) throw new BooksError("Enter the vendor.");
    assertNoCardNumber(vendor, s(f, "notes"));
    // Books audit Dec 2, 2026: a due date before the bill date (a typo) showed the bill overdue from the day it was added
    const billDate = date(f, "billDate", "bill date");
    const dueDate = date(f, "dueDate", "due date");
    if (dueDate < billDate) throw new BooksError("The due date can't be before the bill date.");
    // Books Spec P2-38: a bill that looks like one already entered stops (Books Options, Duplicate Bill Check)
    await (await import("@/lib/books-bill-checks")).assertNotDuplicate(vendor, money(f, "amount"), billDate, s(f, "different") === "on");
    const fileId = await saveFile(f, "file", userId);
    const [b] = await db
      .insert(schema.bookBills)
      .values({ vendor, category: s(f, "category") || null, billDate, dueDate, amountCents: money(f, "amount"), notes: s(f, "notes") || null, fileId, createdBy: userId })
      .returning();
    await bookAudit(userId, "bill_added", "book_bill", b.id, { ...b });
    return `Bill number ${b.id} saved.`;
  });
}

export async function payBillAction(f: FormData) {
  return run("bills", async (userId) => {
    const [b] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.id, Number(s(f, "billId"))));
    if (!b) throw new BooksError("Bill not found.");
    if (b.status === "void") throw new BooksError("This bill was voided. A payment can't be recorded on it."); // deep check A11
    await (await import("@/lib/books-bill-checks")).assertBillPayable(b); // Books Spec P2-39
    const paid = money(f, "amount");
    // Books audit Dec 2, 2026: the method list offers the Owner's own methods (item 59), which were refused here
    // ("Choose a payment method"); booked as other with their name, as Add entry and invoice payments do
    const how = await chosenMethod(f, "");
    // Books audit Dec 3, 2026: a payment above what is still owed on the bill (a typo: 1000 for 100) was recorded and
    // left the bill owing less than nothing
    const { openBills } = await import("@/lib/books");
    const left = (await openBills()).find((x) => x.id === b.id)?.balanceCents ?? b.amountCents;
    if (paid > left) throw new BooksError(left > 0 ? `That is more than the ${formatMoney(left)} still owed on this bill.` : "This bill is already paid in full.");
    const row = await claimOnce(`bill-pay:${b.id}`, { cents: String(paid), method: s(f, "method") || "" }, userId, () => addEntry( // A4: pressed twice
      { entryDate: date(f, "date"), kind: "expense", category: b.category, amountCents: paid, method: how.method || null, checkNo: s(f, "checkNo") || null, party: b.vendor, billId: b.id, notes: paidByNote(s(f, "notes") || null, how.name) },
      userId,
    ));
    return `Payment number ${row.id} recorded on bill number ${b.id}.`;
  });
}

/** Q13 (built, Abraham's choice): tax ID numbers kept encrypted (Books Options, Off to start; Owner only). The number is
 * read straight from the form (not through the card-number check, which would refuse a 9-digit number). */
export async function addTaxIdAction(f: FormData) {
  const number = String(f.get("number") ?? "");
  return run("settings", async (userId) => {
    const r = await (await import("@/lib/books-tax-ids")).addTaxId({ name: s(f, "name"), type: s(f, "type"), number, userId });
    return `Kept for ${r.title}, ending ${r.details.last4}.`;
  });
}

export async function retireTaxIdAction(f: FormData) {
  return run("settings", async (userId) => {
    const r = await (await import("@/lib/books-tax-ids")).retireTaxId(Number(s(f, "id")), userId);
    return `The number for ${r.title} is retired.`;
  });
}

/** Q14 (built, Abraham's choice): the Owner removes one old file after review (Books Options, Off to start). */
export async function removeOldFileAction(f: FormData) {
  return run("settings", async (userId) => {
    const me = await (await import("@/lib/auth")).currentStaff();
    const r = await (await import("@/lib/books-retention")).removeOldFile({ fileId: Number(s(f, "fileId")), typed: s(f, "typed"), today: (await import("@/lib/dates")).todayISO(), userId, role: me?.role });
    return `${r.name} was removed. Its record stays in the Activity log.`;
  });
}

/** Q15 (built, Abraham's choice): a supplier credit taken off its bill (Books Options, Off to start). */
export async function addBillCreditAction(f: FormData) {
  return run("bills", async (userId) => {
    const cents = money(f, "amount");
    const billId = Number(s(f, "billId"));
    // Books audit Dec 3, 2026: a double press must not take the same credit off twice (the same 15-second rule as payments)
    const { claimKey, releaseClaim } = await import("@/lib/action-claims");
    const claimed = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`bill-credit:${billId}`}))`);
      return claimKey(tx, `books.bill_credit:${billId}:${cents}`, 15);
    });
    if (!claimed) throw new BooksError("This credit was just recorded (the button was pressed twice). If there really was a second credit of the same amount, wait 15 seconds and add it again.");
    const r = await (await import("@/lib/books-bill-credits")).addBillCredit({ billId, cents, date: date(f, "date"), note: s(f, "note"), userId }).catch(async (e) => {
      await releaseClaim(claimed);
      throw e;
    });
    return `Credit of ${formatMoney(cents)} taken off bill number ${String(r.details.billId)}.`;
  });
}

/** Books Spec P2-22, P2-45, P2-57 to P2-60: Books Records (Books Options, off to start). */
export async function addRecordAction(f: FormData) {
  return run("settings", async (userId) => {
    const R = await import("@/lib/books-records");
    if (!(await R.recordsOn())) throw new BooksError("Turn on Books Records in Books Options first.");
    const kind = s(f, "kind");
    const details: Record<string, string> = {};
    for (const k of Object.keys(R.FIELD_LABEL)) if (s(f, `d_${k}`)) details[k] = s(f, `d_${k}`);
    const amount = s(f, "amount");
    const cents = amount ? (await import("@/lib/books")).parseMoney(amount) : null;
    if (amount && cents === null) throw new BooksError("Check the amount.");
    const fileId = await saveFile(f, "file", userId);
    const r = await R.addRecord({ kind, title: s(f, "title"), details, orderId: bookingId(f), amountCents: cents, startsOn: s(f, "startsOn") || null, endsOn: s(f, "endsOn") || null, followUpOn: s(f, "followUpOn") || null, fileId, userId });
    return `${R.RECORD_KINDS[r.kind as keyof typeof R.RECORD_KINDS].label} number ${r.id} saved.`;
  });
}

export async function decideRecordAction(f: FormData) {
  return run("settings", async () => {
    const R = await import("@/lib/books-records");
    if (!(await R.recordsOn())) throw new BooksError("Turn on Books Records in Books Options first.");
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const d = s(f, "decision");
    if (d !== "approved" && d !== "declined" && d !== "closed") throw new BooksError("Choose a decision.");
    await R.decideRecord(Number(s(f, "id")), d, { role: st?.role ?? "", userId: st?.userId ?? null }, s(f, "note"));
    return d === "approved" ? "Approved. Record the payment in Expenses when it is paid; nothing is paid from here." : d === "declined" ? "Declined." : "Closed (kept on record).";
  });
}

/** Books Spec P4-15: end-of-day cash count and its review (Books Options, off to start). */
export async function cashCountAction(f: FormData) {
  return run("payments", async (userId) => {
    const C = await import("@/lib/books-cash-count");
    if (!(await C.cashCountOn())) throw new BooksError("Turn on End-of-Day Cash Count in Books Options first.");
    const cents = (await import("@/lib/books")).parseMoney(s(f, "counted"));
    if (cents === null) throw new BooksError("Enter the cash counted.");
    const r = await C.recordCashCount(s(f, "day"), cents, userId, s(f, "note"));
    return r.differenceCents === 0 ? "Count saved: it matches the books." : `Count saved: ${r.differenceCents > 0 ? "over" : "short"} by ${formatMoney(Math.abs(r.differenceCents))}. A supervisor reviews it.`;
  });
}

export async function reviewCashCountAction(f: FormData) {
  return run("payments", async () => {
    const C = await import("@/lib/books-cash-count");
    if (!(await C.cashCountOn())) throw new BooksError("Turn on End-of-Day Cash Count in Books Options first.");
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    await C.reviewCashCount(Number(s(f, "id")), { role: st?.role ?? "", userId: st?.userId ?? null }, s(f, "note"));
    return "Count reviewed.";
  });
}

/** Books Spec P4-16 to P4-18: supplies and their movements (Books Options, off to start). */
async function suppliesLib() {
  const S = await import("@/lib/books-supplies");
  if (!(await S.suppliesOn())) throw new BooksError("Turn on Supplies Stock in Books Options first.");
  return S;
}

export async function addSupplyAction(f: FormData) {
  return run("equipment", async (userId) => {
    const s0 = await (await suppliesLib()).addSupply(s(f, "name"), s(f, "unit"), Number(s(f, "reorderAt") || 0), userId);
    return `${s0.name} added to supplies.`;
  });
}

export async function moveSupplyAction(f: FormData) {
  return run("equipment", async () => {
    const S = await suppliesLib();
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    await S.moveSupply({ supplyId: Number(s(f, "id")), kind: s(f, "kind"), qty: Number(s(f, "qty")), reason: s(f, "reason") || null, orderId: bookingId(f), override: s(f, "override") === "on" }, { role: st?.role ?? "", userId: st?.userId ?? null });
    return "Stock updated.";
  });
}

/** Books Spec P2-39, P2-40: the Owner approves a bill at or above the amount in Books Options. */
export async function approveBillAction(f: FormData) {
  return run("bills", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    await (await import("@/lib/books-bill-checks")).approveBill(Number(s(f, "id")), { role: st?.role ?? "", userId: st?.userId ?? null });
    return `Bill number ${s(f, "id")} approved. It can be paid now.`;
  });
}

export async function voidBillAction(f: FormData) {
  return run("bills", async (userId) => {
    const id = Number(s(f, "id"));
    if (!s(f, "reason")) throw new BooksError("Say why the bill is being voided.");
    // Deep check Nov 29 U14: the earlier notes are kept under the VOID line (they were overwritten and lost)
    const done = await db.update(schema.bookBills).set({ status: "void", notes: voidNotes(schema.bookBills.notes, s(f, "reason")) }).where(and(eq(schema.bookBills.id, id), ne(schema.bookBills.status, "void"))).returning({ id: schema.bookBills.id }); // D24
    if (!done.length) throw new BooksError("That bill was not found, or it is already void.");
    await bookAudit(userId, "bill_voided", "book_bill", id, { reason: s(f, "reason") });
    return `Bill number ${id} voided (kept on record).`;
  });
}

export async function addRecurringAction(f: FormData) {
  return run("expenses", async (userId) => {
    const vendor = s(f, "vendor");
    if (!vendor) throw new BooksError("Enter the vendor or subscription.");
    const freq = s(f, "frequency");
    if (!["weekly", "monthly", "quarterly", "yearly"].includes(freq)) throw new BooksError("Choose how often.");
    // Books audit Dec 2, 2026: an Owner's own method (item 59) was saved as its key and every "Record" then failed
    // ("Choose a payment method"); now booked as other with its name, carried to each recorded expense
    const how = await chosenMethod(f, "");
    const [r] = await db
      .insert(schema.bookRecurring)
      .values({ vendor, category: s(f, "category") || null, amountCents: money(f, "amount"), method: how.method || null, frequency: freq, nextDate: date(f, "nextDate", "next date"), notes: paidByNote(s(f, "notes") || null, how.name) })
      .returning();
    await bookAudit(userId, "recurring_added", "book_recurring", r.id, { ...r });
    return `Recurring expense "${vendor}" saved.`;
  });
}

/** Record this period's recurring expense: paid now (expense entry) or owed (a bill), then move to the next date. */
export async function recordRecurringAction(f: FormData) {
  return run("expenses", async (userId) => {
    const [r] = await db.select().from(schema.bookRecurring).where(eq(schema.bookRecurring.id, Number(s(f, "id"))));
    if (!r) throw new BooksError("Not found.");
    // Deep check A10 (Nov 27, 2026): never after it was stopped, and a double click records it once: the next date
    // moves on first, only if it is still the date read here
    if (!r.active) throw new BooksError("This recurring expense was stopped. Nothing was recorded.");
    const { recurringAnchorDay } = await import("@/lib/books");
    const next = nextRecurring(r.nextDate, r.frequency, await recurringAnchorDay(r.id));
    // Deep check 0600 M30: moving the date and recording the bill or expense are one step: if the entry can't be saved
    // (for example a locked month), the date stays and nothing is skipped
    await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(schema.bookRecurring)
        .set({ nextDate: next })
        .where(and(eq(schema.bookRecurring.id, r.id), eq(schema.bookRecurring.nextDate, r.nextDate), eq(schema.bookRecurring.active, true)))
        .returning({ id: schema.bookRecurring.id });
      if (!claimed) throw new BooksError("This one was already recorded. Reload the page.");
      if (s(f, "as") === "bill") {
        const [b] = await tx.insert(schema.bookBills).values({ vendor: r.vendor, category: r.category, billDate: r.nextDate, dueDate: r.nextDate, amountCents: r.amountCents, recurringId: r.id, createdBy: userId }).returning();
        await bookAudit(userId, "bill_added", "book_bill", b.id, { fromRecurring: r.id }, tx);
      } else {
        await addEntry({ entryDate: r.nextDate <= todayISO() ? r.nextDate : todayISO(), kind: "expense", category: r.category, amountCents: r.amountCents, method: r.method, party: r.vendor, notes: ((by) => (by ? `Recurring (${r.frequency}). ${by}` : `Recurring (${r.frequency})`))(r.notes?.match(/Paid by [^.]+\./)?.[0]) }, userId, tx);
      }
    });
    await bookAudit(userId, "recurring_recorded", "book_recurring", r.id, { next });
    return `Recorded ${r.vendor}. Next one: ${next}.`;
  });
}

export async function stopRecurringAction(f: FormData) {
  return run("expenses", async (userId) => {
    const id = Number(s(f, "id"));
    await db.update(schema.bookRecurring).set({ active: false }).where(eq(schema.bookRecurring.id, id));
    await bookAudit(userId, "recurring_stopped", "book_recurring", id, {});
    return "Stopped (kept on record).";
  });
}

/* ---- categories, settings, locks ---- */

export async function addCategoryAction(f: FormData) {
  return run("settings", async (userId) => {
    const name = s(f, "name");
    if (!name || name.length > 60) throw new BooksError("Enter a category name.");
    const [c] = await db.insert(schema.bookCategories).values({ name, kind: "expense", sortOrder: 100 }).onConflictDoUpdate({ target: schema.bookCategories.name, set: { active: true } }).returning();
    await bookAudit(userId, "category_added", "book_category", c.id, { name });
    return `Category "${name}" added.`;
  });
}

/** Books plan B7 (Website-First p8, Complete Rental System p14): add the documents' missing expense categories. */
export async function addDocCategoriesAction() {
  return run("settings", async (userId) => {
    const added = await (await import("@/lib/books-doc-categories")).addDocCategories(userId);
    if (!added.length) throw new BooksError("Choose which names in Books Options first.");
    return `Added or turned back on: ${added.join(", ")}.`;
  });
}

export async function toggleCategoryAction(f: FormData) {
  return run("settings", async (userId) => {
    const id = Number(s(f, "id"));
    const [c] = await db.select().from(schema.bookCategories).where(eq(schema.bookCategories.id, id));
    if (!c) throw new BooksError("Not found.");
    const name = s(f, "rename") || c.name;
    // Books audit Dec 2, 2026: a new name taken by another category failed with "Something went wrong", and a name of
    // any length was saved (a new category allows 60 characters)
    if (name.length > 60) throw new BooksError("A category name is 60 characters at most.");
    if (name !== c.name) {
      const [other] = await db.select({ id: schema.bookCategories.id }).from(schema.bookCategories).where(and(eq(schema.bookCategories.name, name), ne(schema.bookCategories.id, id)));
      if (other) throw new BooksError(`There is already a category called "${name}".`);
    }
    await db.update(schema.bookCategories).set({ active: s(f, "active") === "on", name }).where(eq(schema.bookCategories.id, id));
    await bookAudit(userId, "category_changed", "book_category", id, { before: c, active: s(f, "active") === "on", name });
    return "Category updated.";
  });
}

/** Q10 (built, Abraham's choice): equipment values pasted as a list, by the people Books Options allows. */
export async function saveUnitValuesAction(f: FormData) {
  const text = String(f.get("values") ?? "");
  return run("reports", async (userId) => {
    const U = await import("@/lib/books-unit-values");
    const who = await U.unitValuesWho();
    if (!who) throw new BooksError("Values are entered in Equipment Units when a unit is added. Books Options, Who Enters Equipment Values, can allow it here.");
    if (who === "owner" && (await (await import("@/lib/auth")).currentStaff())?.role !== "owner") throw new BooksError("Only the Owner can enter equipment values here.");
    assertNoCardNumber(text);
    const n = await U.setUnitValues(text, userId);
    return n ? `${n} unit${n === 1 ? "" : "s"} saved.` : "Nothing changed.";
  });
}

export async function saveBookSettingsAction(f: FormData) {
  return run("settings", async (userId) => {
    // Q19 (built, Abraham's choice): Books Options "Who May Change Sola Rate and Reminders"; empty = any Books staff (today)
    if ((await (await import("@/lib/books-options")).booksOptionNow("booksSettingsWho")) === "owner" && (await (await import("@/lib/auth")).currentStaff())?.role !== "owner")
      throw new BooksError("Only the Owner can change these settings.");
    const pct = s(f, "solaFeePercent");
    const fixed = parseMoney(s(f, "solaFeeFixed") || "0");
    const days = Number(s(f, "bookReminderDays"));
    if (!/^\d{1,2}(\.\d{1,3})?$/.test(pct)) throw new BooksError("Enter the Sola rate as a percent, for example 2.9.");
    if (fixed === null || fixed < 0) throw new BooksError("Enter the per-payment fee, for example 0.30.");
    if (!(days >= 1 && days <= 60)) throw new BooksError("Reminder days must be 1 to 60.");
    const { checkTermsDays } = await import("@/lib/invoices");
    const terms = checkTermsDays(s(f, "invoiceTermsDays") || 0);
    // Hark's review L9: an overdrawn account starts below zero: -250.00 or (250.00)
    const typedOpening = s(f, "openingCash").trim().replace(/^\((.*)\)$/, "-$1");
    const opening = parseMoney(typedOpening || "0");
    if (opening === null) throw new BooksError("Enter the opening cash balance, for example 2500.00 (or -250.00 if the account was overdrawn).");
    const openingDate = isoDate(s(f, "openingDate")) ?? "";
    // decision B3 (Q58): the opening cash is Owner only; BK-07: locked after the accountant's approval when chosen
    const was = await getSettings();
    if (String(was.bookOpeningCashCents ?? "0") !== String(opening) || String(was.bookOpeningDate ?? "") !== openingDate) {
      const { currentStaff } = await import("@/lib/auth");
      await (await import("@/lib/books-chart-lock")).assertChartEditable({ role: (await currentStaff())?.role, unlockTyped: s(f, "unlock") });
    }
    // Deep check Nov 30 06:00 A32: everything is checked before anything is saved (a wrong opening balance said "Nothing
    // was saved" after the Sola rate and reminder days had been saved)
    await saveSetting("solaFeePercent", pct, userId);
    await saveSetting("solaFeeCents", String(fixed), userId);
    await saveSetting("bookReminderDays", String(days), userId);
    await saveSetting("bookOpeningCashCents", String(opening), userId);
    await saveSetting("bookOpeningDate", openingDate, userId);
    await saveSetting("invoiceTermsDays", String(terms), userId);
    await bookAudit(userId, "settings_saved", "settings", null, { pct, fixed, days, openingCash: s(f, "openingCash"), openingDate: s(f, "openingDate"), invoiceTermsDays: terms });
    return "Settings saved.";
  });
}

/**
 * Admin handoff Phase 2 (Nov 27, 2026): two switches that were set in code, now Owner settings. Live refunds sends real
 * money back to cards, so turning it on needs the safety check (a fresh code and typed words) while that check is on.
 * Turning either one off never needs a code. Owner only, audited.
 */
/** Books audit (parked): what the customer's invoice shows once its booking is cancelled. Owner only; a draft. */
export async function saveCancelledInvoiceAction(f: FormData) {
  return run("settings", async (userId) => {
    const { currentStaff } = await import("@/lib/auth");
    const me = await currentStaff();
    if (me?.role !== "owner") throw new BooksError("Only the Owner can change this.");
    const v = s(f, "invoiceCancelledBooking");
    if (!["asToday", "nothingOwed", "voidCredit", "refundDue"].includes(v)) throw new BooksError("Choose one of the four.");
    const before = (await getSettings()).invoiceCancelledBooking;
    await saveSetting("invoiceCancelledBooking", v, userId);
    await bookAudit(userId, "cancelled_invoice_saved", "settings", null, { before, after: v });
    const { cancelledWordsApproved } = await import("@/lib/invoices");
    return (await cancelledWordsApproved()) ? "Saved." : "Saved as a draft. Nothing changes until Abraham approves it.";
  });
}

/**
 * Books deep audit (Dec 3, 2026; new plan rule R6): "Undo the last change" on the Books settings cards that had none.
 * Owner only; each undo is a new change in the settings history and Activity. The opening cash and its date are left
 * alone while the accountant's approval locks them (they are undone only when they could be changed by hand). The two
 * money switches (live refunds, invoice emails) have no undo: turning money on stays a deliberate choice.
 */
const UNDO_GROUPS: Record<string, { tab: string; source: string; keys: string[] }> = {
  settings: { tab: "settings", source: "Bookkeeping: Sola Rate and Reminders", keys: ["solaFeePercent", "solaFeeCents", "bookReminderDays", "invoiceTermsDays", "bookOpeningCashCents", "bookOpeningDate"] },
  cancelled: { tab: "settings", source: "Bookkeeping: A Cancelled Booking's Invoice", keys: ["invoiceCancelledBooking"] },
  towns: { tab: "tax", source: "Bookkeeping: Sales with a Town We Could Not Place", keys: ["booksCountyTowns"] },
};
const OPENING_KEYS = ["bookOpeningCashCents", "bookOpeningDate"];

export async function undoBooksSettingsAction(f: FormData) {
  const page = String(f.get("page") ?? "").trim(); // a fixed hidden value, read before run()
  const group = Object.prototype.hasOwnProperty.call(UNDO_GROUPS, page) ? UNDO_GROUPS[page] : null;
  return run(group?.tab ?? "settings", async (userId) => {
    if (!group) throw new BooksError("Choose what to undo.");
    const staff = await (await import("@/lib/auth")).currentStaff();
    if (staff?.role !== "owner") throw new BooksError("Only the Owner can undo a settings change.");
    let keys = group.keys;
    if (page === "settings") {
      try {
        await (await import("@/lib/books-chart-lock")).assertChartEditable({ role: staff.role, unlockTyped: s(f, "unlock") });
      } catch {
        keys = keys.filter((k) => !OPENING_KEYS.includes(k)); // locked by the accountant's approval: left as it is
      }
    }
    const { undoLastSettingsChange } = await import("@/lib/undo-settings");
    const r = await undoLastSettingsChange(keys as never, userId, group.source);
    if (!r.restored.length && !r.skipped.length) return "Nothing to undo.";
    if (!r.restored.length) throw new BooksError("Not undone: it was changed again since. Change it by hand.");
    return r.skipped.length ? "The last change was undone, except what was changed again since." : "The last change was undone.";
  });
}

export async function saveRefundSwitchesAction(f: FormData) {
  return run("settings", async (userId) => {
    const { currentStaff } = await import("@/lib/auth");
    const me = await currentStaff();
    if (me?.role !== "owner") throw new BooksError("Only the Owner can change these two switches.");
    const before = await getSettings();
    const wasOn = before.liveRefundsOn === true || String(before.liveRefundsOn) === "true";
    const refunds = s(f, "liveRefundsOn") === "on";
    const invoices = s(f, "invoiceEmailOn") === "on";
    const { sensitiveRefusal } = await import("@/lib/switch-guard");
    const refusal = await sensitiveRefusal(userId, "liveRefundsOn", refunds && !wasOn, f);
    if (refusal) throw new BooksError(`Not saved. ${refusal}`);
    await saveSetting("liveRefundsOn", refunds, userId);
    await saveSetting("invoiceEmailOn", invoices, userId);
    await bookAudit(userId, "refund_switches_saved", "settings", null, { liveRefundsOn: refunds, invoiceEmailOn: invoices, before: { liveRefundsOn: before.liveRefundsOn, invoiceEmailOn: before.invoiceEmailOn } });
    return `Saved. Live refunds: ${refunds ? "on" : "off"}. Email invoices to customers: ${invoices ? "on" : "off"}.`;
  });
}

/** Books deep check B-34 (Dec 3, 2026): a card chargeback added by hand (Sola), and its status. */
export async function addChargebackAction(f: FormData) {
  return run("refunds", async (userId) => {
    const { addChargeback } = await import("@/lib/books-chargebacks");
    const cb = await addChargeback({ provider: s(f, "provider"), orderId: bookingId(f), amountCents: money(f, "amount"), feeCents: optMoney(f, "fee"), disputeDate: s(f, "date"), reason: s(f, "reason"), status: s(f, "status") }, userId);
    return `Chargeback of ${formatMoney(cb.amountCents)} added${cb.status === "lost" ? " and booked as money out" : ""}.`;
  });
}

export async function setChargebackStatusAction(f: FormData) {
  return run("refunds", async (userId) => {
    const { setChargebackStatus } = await import("@/lib/books-chargebacks");
    const cb = await setChargebackStatus(Number(s(f, "id")), s(f, "status"), userId);
    return cb.status === "lost" ? "Marked lost and booked as money out." : `Marked ${cb.status}.`;
  });
}

/** Books Spec P3-13: undo a statement upload (its lines set aside; nothing deleted). */
export async function undoImportAction(f: FormData) {
  return run("bank", async (userId) => {
    const U = await import("@/lib/books-import-undo");
    if (!(await U.importUndoOn())) throw new BooksError("Undo a Statement Upload is off in Books Options.");
    const n = await U.undoImport(s(f, "key"), userId);
    return `Upload undone: ${n} ${n === 1 ? "line" : "lines"} set aside. Nothing was deleted.`;
  });
}

/** Books Spec P2-37: a bill's lines, its sales tax and its purchase order. */
export async function saveBillLinesAction(f: FormData) {
  return run("bills", async (userId) => {
    const L = await import("@/lib/books-bill-lines");
    if (!(await L.billLinesOn())) throw new BooksError("Bill Lines is off in Books Options.");
    const d = await L.saveBillLines({ billId: Number(s(f, "id")), linesText: s(f, "lines"), tax: s(f, "tax"), poNumber: s(f, "po") }, userId);
    return `Bill number ${d.billId}: ${d.lines.length} ${d.lines.length === 1 ? "line" : "lines"} saved${d.poNumber ? `, purchase order ${d.poNumber}` : ""}.`;
  });
}

/** Books Spec P2-20: a chargeback's case (deadline, proof checklist, day sent). */
export async function saveChargebackCaseAction(f: FormData) {
  return run("refunds", async (userId) => {
    const C = await import("@/lib/books-chargeback-cases");
    if (!(await C.casesOn())) throw new BooksError("Chargeback Cases is off in Books Options.");
    const k = await C.saveCase({ chargebackId: Number(s(f, "id")), deadline: s(f, "deadline"), submittedOn: s(f, "submitted"), have: f.getAll("have").map(String), note: s(f, "note") }, userId);
    return `Case saved: ${k.have.length} of ${(await C.evidenceList()).length} proofs ticked${k.submittedOn ? `, sent ${k.submittedOn}` : k.deadline ? `, due ${k.deadline}` : ""}.`;
  });
}

/** Books deep check B-33 (Dec 3, 2026): the cash and checks ticked went to the bank in one deposit (a record). */
export async function makeDepositAction(f: FormData) {
  return run("payments", async (userId) => {
    const { makeDeposit } = await import("@/lib/books-deposits");
    const ids = f.getAll("entryId").map((v) => Number(v));
    const dep = await makeDeposit(ids, s(f, "depositDate"), userId, s(f, "notes"));
    return `Deposit of ${formatMoney(dep.totalCents)} on ${dep.depositDate} recorded (${ids.length} item${ids.length === 1 ? "" : "s"}).`;
  });
}

/** Books deep check B-31 (Dec 3, 2026): a sales tax return marked filed and paid (a record; no money moves). */
export async function markTaxFiledAction(f: FormData) {
  return run("tax", async (userId) => {
    const { findTaxPeriod, markTaxFiled } = await import("@/lib/books-tax-filings");
    const { booksSettings, salesTaxFrequency } = await import("@/lib/books-settings");
    const label = s(f, "period");
    const period = findTaxPeriod(label, Number(s(f, "year")) || Number(todayISO().slice(0, 4)), salesTaxFrequency(await booksSettings()));
    if (!period) throw new BooksError("Choose a sales tax period.");
    const amountCents = optMoney(f, "amount");
    await markTaxFiled({ period, filedOn: s(f, "filedOn"), confirmation: s(f, "confirmation"), amountCents, method: s(f, "method") || "bank" }, userId);
    return `${period.label} is marked filed${amountCents ? ` and paid (${formatMoney(amountCents)}, entered as a Sales tax payment)` : ""}.`;
  });
}

/** Books Spec P2-31, P2-34: filing proof and amended returns (Books Options, off to start). */
export async function taxProofAction(f: FormData) {
  return run("tax", async (userId) => {
    const T = await import("@/lib/books-tax-amend");
    if (!(await T.taxDetailsOn())) throw new BooksError("Turn on Sales Tax Filing Details in Books Options first.");
    const fileId = await saveFile(f, "file", userId);
    await T.addFilingProof({ period: s(f, "period"), preparedBy: s(f, "preparedBy"), reviewedBy: s(f, "reviewedBy"), fileId, userId });
    return "Filing details saved.";
  });
}

export async function amendedReturnAction(f: FormData) {
  return run("tax", async (userId) => {
    const T = await import("@/lib/books-tax-amend");
    if (!(await T.taxDetailsOn())) throw new BooksError("Turn on Sales Tax Filing Details in Books Options first.");
    const change = (await import("@/lib/books")).parseMoney(s(f, "change") || "0");
    if (change === null) throw new BooksError("Enter the change in tax (minus for less).");
    const fileId = await saveFile(f, "file", userId);
    await T.addAmendedReturn({ period: s(f, "period"), filedOn: s(f, "filedOn"), reason: s(f, "reason"), confirmation: s(f, "confirmation"), changeCents: change, fileId, userId });
    return "Amended return recorded next to the original. Enter any extra payment as a Sales tax payment.";
  });
}

/** Books deep check B-43 (Dec 3, 2026): close the year (every step ticked and confirmed) = lock its twelve months. */
export async function closeYearAction(f: FormData) {
  return run("settings", async (userId) => {
    if (s(f, "confirm") !== "yes") throw new BooksError("Tick Yes, Close the Year to confirm.");
    const { closeYear } = await import("@/lib/books-year-close");
    const year = Number(s(f, "year"));
    await closeYear(year, f.getAll("step").map(String), userId, todayISO());
    return `${year} is closed: its twelve months are locked.`;
  });
}

export async function lockMonthAction(f: FormData) {
  return run("settings", async (userId) => {
    const month = s(f, "month");
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BooksError("Choose a month.");
    if (month >= todayISO().slice(0, 7)) throw new BooksError("Only months that have ended can be locked.");
    // Books Spec P1-13: with "Month Close Checklist" set to block, nothing on the checklist may be open
    try {
      await (await import("@/lib/books-close-checklist")).assertCanClose(month);
    } catch (e) {
      throw new BooksError(e instanceof Error ? e.message : "Not locked.");
    }
    // Deep check A17 (Nov 27, 2026): a month that was reopened is locked again too (it was left open before)
    await db
      .insert(schema.bookLocks)
      .values({ month, lockedBy: userId })
      .onConflictDoUpdate({ target: schema.bookLocks.month, set: { status: "locked", lockedBy: userId, lockedAt: new Date() } });
    await bookAudit(userId, "month_locked", "book_lock", month, {});
    return `${month} is locked. Nothing dated in it can be added.`;
  });
}

/* ---- bank and card reconciliation ---- */

export async function importStatementAction(f: FormData) {
  return run("bank", async (userId) => {
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) throw new BooksError("Choose a CSV file.");
    if (file.size > MAX_FILE) throw new BooksError("That file is too large.");
    const text = await file.text();
    // Books Spec P1-21 (Dec 3, 2026): OFX and QFX too, when Books Options allows them (CSV only to start)
    const O = await import("@/lib/bank-ofx");
    const ofx = O.looksLikeOfx(file.name, text);
    if (ofx && (await (await import("@/lib/books-options")).booksOptionNow("booksBankFileTypes")) !== "csvOfx") throw new BooksError("OFX and QFX files are off. Turn them on in Books Options (Bank File Types), or download a CSV from the bank.");
    const details = (await (await import("@/lib/books-options")).booksOptionNow("booksBankFileDetails")) === "on";
    // Q5 (built as far as it is free): a Plaid transactions file, when Books Options "Bank Feed" allows it
    const PL = await import("@/lib/bank-plaid");
    const plaid = !ofx && PL.looksLikePlaid(file.name, text);
    if (plaid && (await (await import("@/lib/books-options")).booksOptionNow("booksBankFeed")) !== "plaidFile") throw new BooksError("Plaid files are off. Books Options, Bank Feed, can allow them; or download a CSV from the bank.");
    const read = ofx ? O.parseStatementOfx(text) : plaid ? PL.parsePlaidJson(text) : parseStatementCsv(text, details);
    const pending = "pendingSkipped" in read ? (read.pendingSkipped ?? 0) : 0;
    // Books Spec P3-4: account numbers in the lines are kept as their last four digits
    const { maskAccountNumbers } = await import("@/lib/books");
    const lines = read.map((l) => ({ ...l, description: maskAccountNumbers(l.description) }));
    if (!lines.length) throw new BooksError("No transactions found in that file.");
    const account = s(f, "account") === "card" ? "card" : "bank";
    // Skip lines already imported (same date, description and amount). Deep check Nov 30 11:58 B26: by count, so two
    // identical real lines (two $5.00 charges at the same shop that day) are both kept, and importing the same file
    // again still adds nothing
    const existing = await db.select().from(schema.bookBankLines);
    const key = (l: { lineDate: string; description: string; amountCents: number }) => `${account}|${l.lineDate}|${l.description}|${l.amountCents}`;
    const have = new Map<string, number>();
    for (const l of existing) {
      const k = `${l.account}|${l.lineDate}|${maskAccountNumbers(l.description)}|${l.amountCents}`;
      have.set(k, (have.get(k) ?? 0) + 1);
    }
    const fresh = lines.filter((l) => {
      const k = key(l);
      const left = have.get(k) ?? 0;
      if (left > 0) {
        have.set(k, left - 1); // this one is already in the books
        return false;
      }
      return true;
    });
    // Books Spec P1-12 (Dec 3, 2026): a line dated in a locked month is flagged for review, never booked into that month
    const locked = new Set<string>();
    for (const m of new Set(fresh.map((l) => l.lineDate.slice(0, 7)))) if (await isLocked(`${m}-01`)) locked.add(m);
    if (fresh.length) await db.insert(schema.bookBankLines).values(fresh.map((l) => ({ ...l, account, importName: file.name.slice(0, 200), ...(locked.has(l.lineDate.slice(0, 7)) ? { matchNote: "Dated in a locked month: review it; nothing is booked into that month" } : {}) })));
    const lateCount = fresh.filter((l) => locked.has(l.lineDate.slice(0, 7))).length;
    await bookAudit(userId, "statement_imported", "book_bank_lines", null, { file: file.name, lines: lines.length, added: fresh.length, account });
    const st = await getSettings();
    const before = (await db.select({ id: schema.bookBankLines.id }).from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "unmatched"))).map((r) => r.id);
    const matched = await autoMatch(st.solaFeePercent, st.solaFeeCents, (await import("@/lib/books-settings")).bankMatchDays(st as unknown as Record<string, unknown>), await solaMatchNow());
    await (await import("@/lib/bank-line-tools")).auditAutoMatched(before, userId); // Books Spec P1-26
    return `Imported ${fresh.length} new line${fresh.length === 1 ? "" : "s"} (${lines.length - fresh.length} already there). ${matched} matched automatically.${pending ? ` ${pending} pending left out: they come in once the bank posts them.` : ""}${lateCount ? ` ${lateCount} dated in a locked month: review ${lateCount === 1 ? "it" : "them"}.` : ""}`;
  });
}

export async function autoMatchAction() {
  return run("bank", async (userId) => {
    const st = await getSettings();
    const before = (await db.select({ id: schema.bookBankLines.id }).from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "unmatched"))).map((r) => r.id);
    const matched = await autoMatch(st.solaFeePercent, st.solaFeeCents, (await import("@/lib/books-settings")).bankMatchDays(st as unknown as Record<string, unknown>), await solaMatchNow());
    await bookAudit(userId, "auto_match", "book_bank_lines", null, { matched });
    await (await import("@/lib/bank-line-tools")).auditAutoMatched(before, userId); // Books Spec P1-26
    return `${matched} line${matched === 1 ? "" : "s"} matched.`;
  });
}

export async function matchLineAction(f: FormData) {
  return run("bank", async (userId) => {
    const id = Number(s(f, "id"));
    const ids = s(f, "entryIds").split(/[\s,#]+/).filter(Boolean).map(Number).filter((x) => Number.isInteger(x) && x > 0);
    const ignore = s(f, "ignore") === "1";
    if (!ignore && !ids.length) throw new BooksError("Enter the entry number(s) this line matches.");
    // Books audit Dec 2, 2026: the numbers were never checked, so a typo matched the line to an entry that does not
    // exist (the line left the unmatched list with nothing behind it), and one entry could be matched to two lines
    // (automatic matching never does that). Each number must be an entry in the books not matched to another line.
    const [cur] = await db.select({ status: schema.bookBankLines.status }).from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id));
    if (cur?.status !== "unmatched") throw new BooksError("That statement line was not found, or it is already matched or ignored.");
    if (!ignore) {
      const uniq = [...new Set(ids)];
      const found = new Set((await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(inArray(schema.bookEntries.id, uniq))).map((r) => r.id));
      const missing = uniq.filter((x) => !found.has(x));
      if (missing.length) throw new BooksError(`There is no entry number ${missing.join(", ")} in the books. Check the number${missing.length === 1 ? "" : "s"}.`);
      const used = new Set<number>();
      for (const l of await db.select({ id: schema.bookBankLines.id, ids: schema.bookBankLines.matchedEntryIds }).from(schema.bookBankLines).where(and(eq(schema.bookBankLines.status, "matched"), ne(schema.bookBankLines.id, id)))) for (const x of l.ids ?? []) used.add(x);
      const taken = uniq.filter((x) => used.has(x));
      if (taken.length) throw new BooksError(`Entry number ${taken.join(", ")} is already matched to another statement line.`);
    }
    // Deep check Nov 30 06:00 A32: only a line still waiting is matched or ignored (a line already matched, or added to
    // the books as its own entry, lost its link to that entry)
    const done = await db
      .update(schema.bookBankLines)
      .set(ignore ? { status: "ignored", matchNote: s(f, "note") || "Ignored (e.g. transfer between accounts)" } : { status: "matched", matchedEntryIds: ids, matchNote: `Matched by hand to number ${ids.join(", #")}` })
      .where(and(eq(schema.bookBankLines.id, id), eq(schema.bookBankLines.status, "unmatched")))
      .returning({ id: schema.bookBankLines.id });
    if (!done.length) throw new BooksError("That statement line was not found, or it is already matched or ignored.");
    await bookAudit(userId, ignore ? "line_ignored" : "line_matched", "book_bank_line", id, { ids });
    return ignore ? "Line marked as ignored." : "Line matched.";
  });
}

/** Books Spec P1-24: Split, Transfer and Flag for the Owner (Books Options, "Bank Line Tools"). */
async function lineTools() {
  const T = await import("@/lib/bank-line-tools");
  if (!(await T.lineToolsOn())) throw new BooksError("Turn on Bank Line Tools in Books Options first.");
  return T;
}

export async function flagLineAction(f: FormData) {
  return run("bank", async (userId) => {
    await (await lineTools()).flagLine(Number(s(f, "id")), s(f, "question"), userId);
    return "Line flagged for the Owner. It stays under Not matched.";
  });
}

export async function transferLineAction(f: FormData) {
  return run("bank", async (userId) => {
    await (await lineTools()).transferLine(Number(s(f, "id")), s(f, "otherId") ? Number(s(f, "otherId")) : null, userId);
    return s(f, "otherId") ? "Both lines marked as a transfer between your own accounts." : "Line marked as a transfer between your own accounts.";
  });
}

export async function splitLineAction(f: FormData) {
  return run("bank", async (userId) => {
    const parts: { category: string; cents: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const amount = s(f, `amount${i}`);
      if (!amount) continue;
      const cents = (await import("@/lib/books")).parseMoney(amount);
      if (cents === null) throw new BooksError(`Check the amount ${amount}.`);
      parts.push({ category: s(f, `category${i}`), cents });
    }
    const ids = await (await lineTools()).splitLine(Number(s(f, "id")), parts, userId);
    return `Split into entries number ${ids.join(", ")}.`;
  });
}

/* ---- equipment and mileage ---- */

export async function addEquipmentAction(f: FormData) {
  return run("equipment", async (userId) => {
    const productId = n(f, "productId");
    let name = s(f, "name");
    if (productId && !name) name = (await db.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, productId)))[0]?.name ?? "";
    if (!name) throw new BooksError("Choose the rental item or enter a name.");
    const qty = Number(s(f, "qty") || 1);
    const life = Number(s(f, "lifeYears") || 5);
    // Books audit Dec 2, 2026: whole numbers only (2.5 passed the check and the save failed with a page error)
    if (!(Number.isInteger(qty) && qty >= 1 && qty <= 999) || !(Number.isInteger(life) && life >= 1 && life <= 40)) throw new BooksError("Check the quantity and years.");
    const purchaseDate = date(f, "purchaseDate", "purchase date");
    // Books audit Dec 2, 2026: a locked month takes nothing new (equipment changes its depreciation and balance sheet)
    if (await isLocked(purchaseDate)) throw new BooksError(`${purchaseDate.slice(0, 7)} is locked. Use a purchase date in an open month.`);
    const [q] = await db.insert(schema.bookEquipment).values({ productId, name, purchaseDate, costCents: money(f, "cost", "cost per unit"), qty, lifeYears: life, notes: s(f, "notes") || null }).returning();
    await bookAudit(userId, "equipment_added", "book_equipment", q.id, { ...q });
    return `${name} added to equipment.`;
  });
}

/** Books Spec P4-1, P4-19: a piece of equipment's details (only while Equipment Details is on). */
export async function equipmentDetailsAction(f: FormData) {
  return run("equipment", async (userId) => {
    if ((await (await import("@/lib/books-options")).booksOptionNow("booksEquipmentDetails")) !== "on") throw new BooksError("Equipment Details is off in Books Options.");
    const { setEquipmentDetails } = await import("@/lib/books-equipment");
    const q = await setEquipmentDetails(Number(s(f, "id")), { assetTag: s(f, "assetTag"), category: s(f, "category"), serial: s(f, "serial"), condition: s(f, "condition"), location: s(f, "location"), inServiceDate: s(f, "inServiceDate"), salvageCents: s(f, "salvage") ? money(f, "salvage", "salvage value") : null }, userId);
    return `${q.name}: details saved.`;
  });
}

/** Books deep check B-44 (Dec 3, 2026): equipment sold or thrown away (once): depreciation stops that month. */
export async function disposeEquipmentAction(f: FormData) {
  return run("equipment", async (userId) => {
    const { disposeEquipment } = await import("@/lib/books-equipment");
    const q = await disposeEquipment(Number(s(f, "id")), date(f, "disposedOn", "date it was sold or thrown away"), optMoney(f, "amount"), s(f, "note") || null, userId);
    return `${q.name}: ${q.disposedCents ? `sold for ${formatMoney(q.disposedCents)}` : "thrown away"} on ${q.disposedOn}.`;
  });
}

export async function addMileageAction(f: FormData) {
  return run("mileage", async (userId) => {
    const miles = Number(s(f, "miles"));
    if (!(miles > 0 && miles < 2000)) throw new BooksError("Enter the miles driven.");
    const tripDate = date(f, "tripDate", "trip date");
    // Books audit Dec 2, 2026: a locked month takes nothing new ("Nothing dated in it can be added"); trips were added
    if (await isLocked(tripDate)) throw new BooksError(`${tripDate.slice(0, 7)} is locked. Date the trip in an open month.`);
    const [t] = await db
      .insert(schema.bookMileage)
      .values({ tripDate, vehicle: s(f, "vehicle") || null, driver: s(f, "driver") || null, milesTenths: Math.round(miles * 10), purpose: s(f, "purpose") || "Delivery", orderId: bookingId(f), notes: s(f, "notes") || null, createdBy: userId })
      .returning();
    await bookAudit(userId, "mileage_added", "book_mileage", t.id, { ...t });
    return `Trip saved (${miles} miles).`;
  });
}

export async function reverseMileageAction(f: FormData) {
  return run("mileage", async (userId) => {
    if (!s(f, "reason")) throw new BooksError("Say why it's being corrected.");
    // Deep check A9 (Nov 27, 2026): a trip is corrected once (locked while checked); a correction is never corrected
    const c = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM book_mileage WHERE id = ${Number(s(f, "id"))} FOR UPDATE`);
      const [t] = await tx.select().from(schema.bookMileage).where(eq(schema.bookMileage.id, Number(s(f, "id"))));
      if (!t) throw new BooksError("Not found.");
      if (t.correctsId) throw new BooksError("This trip is itself a correction. Add a new trip instead.");
      const [already] = await tx.select({ id: schema.bookMileage.id }).from(schema.bookMileage).where(eq(schema.bookMileage.correctsId, t.id));
      if (already) throw new BooksError("This trip was already corrected.");
      const [row] = await tx
        .insert(schema.bookMileage)
        .values({ tripDate: todayISO(), vehicle: t.vehicle, driver: t.driver, milesTenths: -t.milesTenths, purpose: t.purpose, orderId: t.orderId, notes: `Correction of trip number ${t.id}: ${s(f, "reason")}`, correctsId: t.id, createdBy: userId })
        .returning();
      return { ...row, corrects: t.id };
    });
    await bookAudit(userId, "mileage_corrected", "book_mileage", c.id, { corrects: c.corrects, reason: s(f, "reason") });
    return "Correction added.";
  });
}

/** Abraham EE: categorize a real statement line straight into the books (expense or income), then mark it matched. */
export async function categorizeLineAction(f: FormData) {
  return run("bank", async (userId) => {
    const id = Number(s(f, "id"));
    const [l] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id));
    if (!l) throw new BooksError("Line not found.");
    if (l.status !== "unmatched") throw new BooksError("This line is already matched.");
    const category = s(f, "category");
    if (!category) throw new BooksError("Choose a category.");
    const out = l.amountCents < 0;
    // Deep check 0600 M31 (Nov 27, 2026): a double click added the line to the books twice. The line is claimed (still
    // unmatched) and its entry added in one step; the second click finds it matched.
    const row = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(schema.bookBankLines).set({ status: "matched" }).where(and(eq(schema.bookBankLines.id, id), eq(schema.bookBankLines.status, "unmatched"))).returning({ id: schema.bookBankLines.id });
      if (!claimed) throw new BooksError("This line is already matched.");
      const e = await addEntry(
        {
          entryDate: l.lineDate,
          kind: out ? "expense" : "income",
          category,
          amountCents: Math.abs(l.amountCents),
          method: l.account === "card" ? "card" : "bank",
          party: l.description.slice(0, 120),
          notes: `From ${l.account} statement${l.importName ? ` (${l.importName})` : ""}`,
        },
        userId,
        tx,
      );
      await tx.update(schema.bookBankLines).set({ matchedEntryIds: [e.id], matchNote: `Added to the books as number ${e.id} (${category})` }).where(eq(schema.bookBankLines.id, id));
      return e;
    });
    await bookAudit(userId, "line_categorized", "book_bank_line", id, { entry: row.id, category });
    return `Added to the books as entry number ${row.id}.`;
  });
}

/** Stripe fees and payouts: pull the latest from Stripe (read-only key). */
export async function syncStripeAction() {
  return run("stripe", async (userId) => {
    const { syncStripeBalance, StripeError } = await import("@/lib/stripe-ops");
    try {
      const r = await syncStripeBalance();
      await bookAudit(userId, "stripe_synced", "stripe", null, r);
      return `Updated from Stripe: ${r.added} new line${r.added === 1 ? "" : "s"}, ${r.payouts} payout${r.payouts === 1 ? "" : "s"}.`;
    } catch (e) {
      if (e instanceof StripeError) throw new BooksError(e.message);
      throw e;
    }
  });
}

/**
 * Books deep check B-04 (Dec 3, 2026): the money on a booking that is not in the books (the books could not record it)
 * is recorded after the Owner's (or an allowed person's) click, split like any booking payment. A second click books
 * nothing: the difference is then $0.
 */
export async function recordMissingInBooksAction(f: FormData) {
  return run("overview", async (userId) => {
    const id = Number(s(f, "orderId"));
    if (!Number.isInteger(id) || id <= 0) throw new BooksError("Booking not found.");
    const { reconcileOrders } = await import("@/lib/order-reconcile");
    const m = (await reconcileOrders()).find((x) => x.id === id && x.check === "books");
    const diff = m ? m.expectedCents - m.actualCents : 0;
    if (diff <= 0) throw new BooksError("Nothing to record: the books already have this booking's payments.");
    const [o] = await db.select({ method: schema.orders.paymentMethod }).from(schema.orders).where(eq(schema.orders.id, id));
    const { recordBookingPayment } = await import("@/lib/books");
    // Books audit (Dec 3, 2026): the person who pressed it is who recorded it, and it is in the Activity log
    await recordBookingPayment(id, diff, o?.method ?? "other", null, undefined, { notes: "Recorded from the Order Totals Check (the books had missed it).", userId });
    await bookAudit(userId, "missing_payment_recorded", "order", id, { before: { inBooksCents: m!.actualCents }, after: { inBooksCents: m!.expectedCents }, recordedCents: diff });
    return `Recorded ${formatMoney(diff)} in the books for this booking.`;
  });
}

/**
 * Books deep check B-08 (Dec 3, 2026): a sale's town that is on no list is put in the county the Owner chose (added to
 * the towns for sales tax); its earlier sales move to that county in the sales tax report. Owner only.
 */
export async function placeTownAction(f: FormData) {
  return run("tax", async (userId) => {
    const staff = await (await import("@/lib/auth")).currentStaff();
    if (staff?.role !== "owner") throw new BooksError("Only the Owner can change the towns for sales tax.");
    const town = s(f, "town").toLowerCase().replace(/\s+/g, " ");
    const county = s(f, "county").replace(/\s+/g, " ");
    if (!/^[a-z][a-z .'-]{0,39}$/.test(town)) throw new BooksError("Write the town name in letters, like Hillcrest.");
    if (!/^[A-Za-z][A-Za-z .'-]{1,29}$/.test(county)) throw new BooksError("Choose the county.");
    const { getSettings, saveSetting } = await import("@/lib/settings");
    const { formatCountyTowns, parseCountyTowns } = await import("@/lib/books-settings");
    const before = String(((await getSettings()) as unknown as Record<string, unknown>).booksCountyTowns ?? "");
    const list = parseCountyTowns(before) ?? {};
    const key = Object.keys(list).find((c) => c.toLowerCase() === county.toLowerCase()) ?? county.replace(/\b\w/g, (c) => c.toUpperCase());
    list[key] = [...new Set([...(list[key] ?? []), town])];
    const next = formatCountyTowns(list);
    if (parseCountyTowns(next) === null) throw new BooksError("The added towns list is full (up to 10 counties, 60 towns each). Edit it in Bookkeeping, Settings.");
    await saveSetting("booksCountyTowns" as never, next as never, userId, "Bookkeeping: Sales with a Town We Could Not Place");
    await db.insert(schema.auditLog).values({ userId, action: "settings.books_town_placed", entityType: "settings", entityId: "booksCountyTowns", before: { booksCountyTowns: before }, after: { booksCountyTowns: next, town, county: key } });
    return `${town.replace(/\b\w/g, (c) => c.toUpperCase())} is now in ${key} County for sales tax.`;
  });
}

/** Books deep check B-16 (Dec 3, 2026): this month's Sola fees from the statement (amount and the statement file). */
export async function addSolaFeesAction(f: FormData) {
  return run("processor", async (userId) => {
    const cents = money(f, "amount", "total fees on the statement");
    const month = s(f, "month");
    const fileId = await saveFile(f, "file", userId);
    const row = await (await import("@/lib/books")).addMonthlySolaFees(month, cents, fileId, userId);
    return `Saved: Sola fees for ${month}, entry number ${row.id}.`;
  });
}

/** Books deep check B-17: the Sola deposit match options (Books Options), read once before matching. */
async function solaMatchNow() {
  const { booksOption } = await import("@/lib/books-options");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  return (await import("@/lib/books")).solaMatchOptions({ booksSolaMatchTolerance: booksOption(st, "booksSolaMatchTolerance"), booksSolaBatchDays: booksOption(st, "booksSolaBatchDays") });
}

/** B-17: add the difference of a Sola deposit matched within the tolerance as a Sola fee (one click, once). */
export async function addSolaDifferenceAction(f: FormData) {
  return run("bank", async (userId) => {
    const st = await getSettings();
    const row = await (await import("@/lib/books")).addSolaDifference(Number(s(f, "lineId")), st.solaFeePercent, st.solaFeeCents, userId);
    return `Saved: the difference as a Sola fee, entry number ${row.id}.`;
  });
}

/** BK-09: Owner only, one click per order: books the money missing on it (Orders Missing From the Books). */
export async function addMissingOrderAction(f: FormData) {
  return run("reports", async (userId) => {
    const { currentStaff } = await import("@/lib/auth");
    const cents = await (await import("@/lib/books-missing-orders")).addMissingOrderToBooks(Number(s(f, "orderId")), userId, (await currentStaff())?.role);
    return `Added ${(cents / 100).toFixed(2)} to the books.`;
  });
}

/** Books Spec rule 4 (Dec 3, 2026): the Owner approves one exact refund request (Owner only; checked again in the library). */
export async function approveRefundRequestAction(f: FormData) {
  return run("refunds", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const RR = await import("@/lib/refund-requests");
    try {
      const row = await RR.approveRefundRequest(Number(s(f, "id")), { role: st?.role ?? "", userId: st?.userId ?? null }, { amountCents: Number(s(f, "cents")) });
      return `${row.status === "pending" ? "Refund sent" : "Refunded"} ${(row.amountCents / 100).toFixed(2)}.`;
    } catch (e) {
      if (e instanceof RR.RefundRequestError) throw new BooksError(e.message);
      throw e;
    }
  });
}

export async function declineRefundRequestAction(f: FormData) {
  return run("refunds", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const RR = await import("@/lib/refund-requests");
    try {
      await RR.declineRefundRequest(Number(s(f, "id")), { role: st?.role ?? "", userId: st?.userId ?? null }, s(f, "note"));
      return "Request declined. Nothing was refunded.";
    } catch (e) {
      if (e instanceof RR.RefundRequestError) throw new BooksError(e.message);
      throw e;
    }
  });
}

/** Books Spec Phase 0 (Dec 3, 2026): the paid services register (Owner only; checked again in the library). */
export async function savePaidServiceAction(f: FormData) {
  return run("settings", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const P = await import("@/lib/paid-services");
    const cents = (k: string) => {
      const v = s(f, k);
      if (!v) return null;
      const n = parseMoney(v);
      if (n === null) throw new BooksError("Enter the cost as an amount like 12.50.");
      return n;
    };
    const id = s(f, "id") ? Number(s(f, "id")) : null;
    try {
      await P.savePaidService(
        id,
        { name: s(f, "name"), purpose: s(f, "purpose"), plan: s(f, "plan"), accounts: s(f, "accounts"), billing: s(f, "billing"), price: s(f, "price"), overage: s(f, "overage"), renewal: s(f, "renewal"), cancellation: s(f, "cancellation"), usage: s(f, "usage"), monthlyCents: cents("monthly"), annualCents: cents("annual"), trialEnds: s(f, "trialEnds") || null, renewsOn: s(f, "renewsOn") || null },
        { role: st?.role ?? "", userId: st?.userId ?? null },
      );
    } catch (e) {
      if (e instanceof P.PaidServiceError) throw new BooksError(e.message);
      throw e;
    }
    return id ? "Service saved." : "Service added.";
  });
}

export async function decidePaidServiceAction(f: FormData) {
  return run("settings", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const P = await import("@/lib/paid-services");
    try {
      const r = await P.decidePaidService(Number(s(f, "id")), s(f, "status") as never, { role: st?.role ?? "", userId: st?.userId ?? null });
      return `${r.name}: ${P.SERVICE_STATUS[r.status as keyof typeof P.SERVICE_STATUS]}. Nothing was signed up for or turned on.`;
    } catch (e) {
      if (e instanceof P.PaidServiceError) throw new BooksError(e.message);
      throw e;
    }
  });
}

/** Books plan B6 (Website-First p9): add the ready-made Bookkeeper role to Staff > Roles (Owner only, once). */
export async function addBookkeeperRoleAction() {
  return run("settings", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const R = await import("@/lib/books-roles");
    if (!(await R.bookkeeperRoleOffered())) throw new BooksError("The Bookkeeper role is not offered (Books Options).");
    try {
      const r = await R.addBookkeeperRole({ role: st?.role ?? "", userId: st?.userId ?? null });
      return r.added ? "The Bookkeeper role was added to Staff > Roles. Give it to a person in Staff." : "The Bookkeeper role is already in Staff > Roles.";
    } catch (e) {
      if (e instanceof R.BookkeeperRoleError) throw new BooksError(e.message);
      throw e;
    }
  });
}

/** Books plan B5 (Website-First p9, p11): add the vendor accounts in use today to the paid services list (Owner only). */
export async function addCurrentVendorsAction() {
  return run("settings", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const P = await import("@/lib/paid-services");
    try {
      const added = await P.addCurrentVendors({ role: st?.role ?? "", userId: st?.userId ?? null });
      return added.length ? `Added: ${added.join(", ")}. Enter each price from its billing page. Nothing was signed up for or changed.` : "They are all on the list already.";
    } catch (e) {
      if (e instanceof P.PaidServiceError) throw new BooksError(e.message);
      throw e;
    }
  });
}

/** Books Spec 4.3 (Dec 3, 2026): complete or reopen a statement reconciliation. */
export async function completeReconciliationAction(f: FormData) {
  return run("bank", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    const begin = parseMoney(s(f, "begin"));
    const end = parseMoney(s(f, "end"));
    if (begin === null || end === null) throw new BooksError("Enter the statement's beginning and ending balances.");
    const fileId = await saveFile(f, "file", st?.userId ?? null);
    const r = await (await import("@/lib/books-reconcile")).completeReconciliation(
      { account: s(f, "account") === "card" ? "card" : "bank", from: s(f, "from"), to: s(f, "to"), beginningCents: begin, endingCents: end, adjustmentNote: s(f, "note"), statementFileId: fileId },
      { role: st?.role ?? "", userId: st?.userId ?? null },
    );
    return r.adjustmentCents ? `Reconciled with an adjustment of ${(r.adjustmentCents / 100).toFixed(2)} (Owner approved).` : "Reconciled. The difference is zero.";
  });
}

export async function reopenReconciliationAction(f: FormData) {
  return run("bank", async () => {
    const { currentStaff } = await import("@/lib/auth");
    const st = await currentStaff();
    if (st?.role === "owner") {
      const rec = await (await import("@/lib/books-reconcile")).reconciliationById(Number(s(f, "id")));
      if (rec) await (await import("@/lib/books-confirm")).requireTypedConfirm(rec.statementDate, s(f, "typed"));
    }
    await (await import("@/lib/books-reconcile")).reopenReconciliation(Number(s(f, "id")), s(f, "reason"), { role: st?.role ?? "", userId: st?.userId ?? null });
    return "Reconciliation reopened. Its record stays.";
  });
}

/* New plan items approved Dec 3, 2026, 2:52 PM ET (each behind a Books Option, Off to start) */

/** A442: a document's own custom field lines. */
export async function saveDocFieldsAction(f: FormData) {
  return run("invoices", async (userId) => {
    const lines = await (await import("@/lib/books-documents")).saveDocFields(Number(s(f, "invoiceId")), String(f.get("lines") ?? ""), userId);
    return `Saved ${lines.length} ${lines.length === 1 ? "line" : "lines"} on the document.`;
  });
}

/** CR-B161, CR-B164, CR-B165: a paid service's limit and costs (Owner only). */
export async function saveServiceMeterAction(f: FormData) {
  return run("settings", async (userId) => {
    const me = await (await import("@/lib/auth")).currentStaff();
    const cents = (k: string) => (s(f, k) ? (parseMoney(s(f, k)) ?? -1) : 0);
    await (await import("@/lib/books-service-costs")).saveMeter(
      { serviceId: Number(s(f, "serviceId")), unit: s(f, "unit"), limit: Number(s(f, "limit") || 0), baseCents: cents("base"), perOrderCents: cents("perOrder"), freeOrders: Number(s(f, "freeOrders") || 0), billedFor: s(f, "billedFor") as never, privacy: s(f, "privacy") },
      { role: me?.role ?? "", userId },
    );
    return "Saved the limit and costs.";
  });
}

export async function recordServiceUsageAction(f: FormData) {
  return run("settings", async (userId) => {
    await (await import("@/lib/books-service-costs")).recordUsage({ serviceId: Number(s(f, "serviceId")), month: s(f, "month"), used: Number(s(f, "used").replace(/,/g, "")), userId });
    return "Usage saved.";
  });
}

export async function markUsageReviewedAction(f: FormData) {
  return run("settings", async (userId) => {
    const me = await (await import("@/lib/auth")).currentStaff();
    await (await import("@/lib/books-service-costs")).markReviewed(s(f, "month"), { role: me?.role ?? "", userId });
    return `The usage review for ${s(f, "month")} is marked done.`;
  });
}

/** A833: vendor contracts. */
export async function addVendorContractAction(f: FormData) {
  return run("settings", async (userId) => {
    const amount = s(f, "amount") ? parseMoney(s(f, "amount")) : null;
    if (s(f, "amount") && amount === null) throw new BooksError("Enter the amount like 1200.00.");
    const r = await (await import("@/lib/books-vendors")).addContract({ vendor: s(f, "vendor"), covers: s(f, "covers"), startsOn: s(f, "startsOn"), endsOn: s(f, "endsOn"), cents: amount, renewal: s(f, "renewal"), notes: s(f, "notes") }, userId);
    return `Contract with ${r.title} saved.`;
  });
}

export async function endVendorContractAction(f: FormData) {
  return run("settings", async (userId) => {
    await (await import("@/lib/books-vendors")).endContract(Number(s(f, "id")), userId);
    return "Contract marked ended. It stays on the list.";
  });
}

/** A835: vendor email templates (the Owner's own words; nothing is sent from here). */
export async function saveVendorTemplateAction(f: FormData) {
  return run("settings", async (userId) => {
    await (await import("@/lib/books-vendors")).saveTemplate({ id: Number(s(f, "id")) || null, name: s(f, "name"), subject: s(f, "subject"), body: String(f.get("body") ?? "") }, userId);
    return "Template saved.";
  });
}

export async function retireVendorTemplateAction(f: FormData) {
  return run("settings", async (userId) => {
    await (await import("@/lib/books-vendors")).retireTemplate(Number(s(f, "id")), userId);
    return "Template retired.";
  });
}

/** CR-B122: the Owner records the new and changed entries of these dates as sent (sync log; nothing is sent). */
export async function recordSyncSentAction(f: FormData) {
  return run("settings", async (userId) => {
    const me = await (await import("@/lib/auth")).currentStaff();
    const n = await (await import("@/lib/books-accounting-sync")).recordSyncSent(s(f, "from"), s(f, "to"), { role: me?.role ?? "", userId });
    return `Recorded ${n} ${n === 1 ? "entry" : "entries"} as sent.`;
  });
}

/** A620: clock in, breaks and clock out (a record only; never payroll). */
export async function clockAction(f: FormData) {
  return run("settings", async (userId) => {
    const what = s(f, "what");
    if (!["in", "breakStart", "breakEnd", "out"].includes(what)) throw new BooksError("Choose Clock In, Start Break, End Break or Clock Out.");
    const r = await (await import("@/lib/books-staff-pay")).clock(Number(s(f, "staffId")), what as "in" | "breakStart" | "breakEnd" | "out", userId);
    return `${r.title}: ${what === "in" ? "clocked in" : what === "out" ? "clocked out" : what === "breakStart" ? "break started" : "break ended"}.`;
  });
}

/** A620: the Owner fixes a shift's times, with a reason. Times are New York times. */
export async function fixShiftAction(f: FormData) {
  return run("settings", async (userId) => {
    const me = await (await import("@/lib/auth")).currentStaff();
    const { nyLocalToIso } = await import("@/lib/books-staff-pay");
    await (await import("@/lib/books-staff-pay")).fixShift(Number(s(f, "id")), { clockIn: nyLocalToIso(s(f, "clockIn")), clockOut: nyLocalToIso(s(f, "clockOut")), reason: s(f, "reason") }, { role: me?.role ?? "", userId });
    return "Shift fixed. The old times are in the Activity log.";
  });
}
