import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
// Deep check Nov 30 03:00 Z15: written text says "Shabbos" (Abraham, Nov 30, 12:42 AM ET)
import { writtenShabbos } from "@/lib/written-shabbos";
import { db, schema } from "@/lib/db";
import { todayISO, addDays } from "@/lib/dates";
import { BooksError, assertNoCardNumber, bookAudit, creditsFor, invoiceOwed, invoicePaidCents, isoDate, openInvoices, ordersForInvoices } from "@/lib/books";
import { BREAKDOWN_LABELS } from "@/lib/pay-breakdown";
import { extraLineLabel, lineDate, secondDayItemLines } from "@/lib/second-day";
import { isShabbosOrYomTov } from "@/lib/jewish-calendar";
import { loadWords, word } from "@/lib/customer-words";
import { formatMoney as money } from "@/lib/money";
import { orderNumber } from "@/lib/order-number";

/**
 * Customer billing (Bookkeeping spec 3): invoices, quotes and credit notes with line items, numbering, statuses,
 * invoices made from bookings, statements and receivables. Tax is entered or copied from the booking, never guessed.
 * Nothing is deleted: an issued document is voided (with a reason) or corrected with a credit note.
 */

export type DocKind = "invoice" | "quote" | "credit_note";
export const KIND_PREFIX: Record<DocKind, string> = { invoice: "INV", quote: "Q", credit_note: "CN" };
export const KIND_NAME: Record<DocKind, string> = { invoice: "Invoice", quote: "Quote", credit_note: "Credit note" };
export const MANUAL_STATUSES = ["disputed", "written_off", "refunded"] as const;
export type DisplayStatus = "Draft" | "Sent" | "Partially paid" | "Paid" | "Overdue" | "Void" | "Refunded" | "Disputed" | "Written off" | "Accepted" | "Issued";

export type LineInput = { description: string; qty: number; unitCents: number; productId?: number | null; detail?: string | null; lineKind?: "item" | "second_day" | "delivery" | "discount" | null };
export type Invoice = typeof schema.bookInvoices.$inferSelect;

/**
 * Books deep check B-27 (Dec 3, 2026): the number prefixes and the year in the number are the Owner's (Bookkeeping,
 * Settings, Books Options): "Invoice: INV" per line; nothing set = INV, Q and CN with no year (today). Old documents
 * keep their numbers. With the year: INV-2027-0001, counting again from 0001 each year.
 */
export function parsePrefixes(raw: unknown): Record<DocKind, string> | null {
  const out: Record<DocKind, string> = { ...KIND_PREFIX };
  const names: Record<string, DocKind> = { invoice: "invoice", quote: "quote", "credit note": "credit_note" };
  for (const line of String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z ]{4,12}):\s*([A-Za-z]{1,6})$/.exec(line);
    const k = m && names[m[1].trim().toLowerCase()];
    if (!k) return null;
    out[k] = m![2].toUpperCase();
  }
  return new Set(Object.values(out)).size === 3 ? out : null;
}

export async function numberStyle(): Promise<{ prefixes: Record<DocKind, string>; year: boolean }> {
  const { booksOptionNow } = await import("@/lib/books-options");
  return { prefixes: parsePrefixes(await booksOptionNow("booksInvoicePrefixes")) ?? { ...KIND_PREFIX }, year: (await booksOptionNow("booksInvoiceYear")) === "year" };
}

export async function nextNumber(kind: DocKind, style?: { prefixes: Record<DocKind, string>; year: boolean }, issueDate?: string) {
  const st = style ?? (await numberStyle());
  const prefix = st.prefixes[kind];
  if (st.year) {
    const y = (issueDate ?? todayISO()).slice(0, 4);
    const [{ n }] = (await db.execute(sql`SELECT coalesce(max(substring(number from ${`^${prefix}-${y}-(\\d+)$`})::int), 0)::int AS n FROM book_invoices WHERE number ~ ${`^${prefix}-${y}-\\d+$`}`)).rows as { n: number }[];
    return `${prefix}-${y}-${String(Number(n) + 1).padStart(4, "0")}`;
  }
  const [{ n }] = (await db.execute(sql`SELECT coalesce(max(substring(number from ${`^${prefix}-(\\d+)$`})::int), 1000)::int AS n FROM book_invoices WHERE number ~ ${`^${prefix}-\\d+$`}`)).rows as { n: number }[];
  return `${prefix}-${Number(n) + 1}`;
}

export function totals(lines: LineInput[], discountCents: number, taxCents: number) {
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitCents, 0);
  return { subtotalCents: subtotal, totalCents: subtotal - discountCents + taxCents };
}

export type NewDoc = {
  kind: DocKind;
  customerName: string;
  customerId?: number | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  billingAddress?: string | null;
  orderId?: number | null;
  issueDate: string;
  termsDays?: number | null;
  dueDate?: string | null;
  lines: LineInput[];
  discountCents?: number;
  taxCents?: number;
  depositRequiredCents?: number;
  taxExempt?: boolean;
  exemptCertNo?: string | null;
  exemptFileId?: number | null;
  notes?: string | null;
  relatedInvoiceId?: number | null;
  issue?: boolean;
};

export async function createDoc(d: NewDoc, userId: number | null) {
  if (!d.customerName.trim()) throw new BooksError("Enter who it's for.");
  if (!isoDate(d.issueDate)) throw new BooksError("Enter the date.");
  const lines = d.lines.filter((l) => l.description.trim() || l.unitCents);
  if (!lines.length) throw new BooksError("Add at least one line.");
  for (const l of lines) {
    if (!l.description.trim()) throw new BooksError("Every line needs a description.");
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 999) throw new BooksError("Quantity must be 1 to 999.");
    // Order discounts (Dec 2, 2026): a booking's discount is its own line with a negative amount (only that kind)
    if (!Number.isInteger(l.unitCents) || (l.unitCents < 0 && !(l.lineKind === "discount" && l.qty === 1))) throw new BooksError("Check the line prices.");
    assertNoCardNumber(l.description);
  }
  assertNoCardNumber(d.notes, d.customerName, d.billingAddress);
  const discount = d.discountCents ?? 0;
  const tax = d.taxExempt ? 0 : (d.taxCents ?? 0);
  if (discount < 0 || tax < 0) throw new BooksError("Discount and tax can't be negative.");
  const t = totals(lines, discount, tax);
  if (t.totalCents < 0) throw new BooksError("The discount can't be more than the subtotal.");
  // Deep check Nov 30 21:00 E8 (D20 for every way in: a booking number typed on a new invoice, a quote made from a
  // booking turned into an invoice): a booking with an invoice that is not void is not invoiced again, or its payments
  // count on both and an unpaid booking is owed twice in "Customers owe"
  if (d.kind === "invoice" && d.orderId) {
    const [has] = await db.select({ number: schema.bookInvoices.number }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.orderId, d.orderId), eq(schema.bookInvoices.kind, "invoice"), sql`${schema.bookInvoices.status} <> 'void'`)).limit(1);
    if (has) throw new BooksError(`Booking number ${orderNumber(d.orderId)} already has invoice ${has.number ?? "(draft)"}. Open it, or void it first.`);
  }
  if (d.kind === "credit_note") {
    if (!d.relatedInvoiceId) throw new BooksError("A credit note needs the invoice it applies to.");
    const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, d.relatedInvoiceId));
    if (!inv || inv.kind !== "invoice" || inv.status !== "open") throw new BooksError("Credit notes apply to an issued invoice.");
    const credited = (await creditsFor([inv.id])).get(inv.id) ?? 0;
    if (t.totalCents + credited > inv.amountCents) throw new BooksError("The credit is more than the invoice total.");
  }
  const due = d.dueDate && isoDate(d.dueDate) ? d.dueDate : addDays(d.issueDate, checkTermsDays(d.termsDays));
  // Extra check H4 (Nov 27, 2026): two documents made at the same moment could read the same last number; the
  // database refuses the second (unique number), so it simply takes the next number and tries again.
  let doc: Invoice | undefined;
  const style = await numberStyle(); // B-27: read once, before any insert
  for (let attempt = 0; !doc; attempt++) {
    try {
      doc = await insertDoc(d, await nextNumber(d.kind, style, d.issueDate), due, t, discount, tax, userId);
    } catch (e) {
      if (attempt < 4 && isUniqueNumberClash(e)) continue;
      throw e;
    }
  }
  await db.insert(schema.bookInvoiceLines).values(lines.map((l, i) => ({ invoiceId: doc.id, description: l.description.trim(), qty: l.qty, unitCents: l.unitCents, lineCents: l.qty * l.unitCents, productId: l.productId ?? null, sortOrder: i, detail: l.detail ?? null, lineKind: l.lineKind ?? null })));
  await bookAudit(userId, `${d.kind}_created`, "book_invoice", doc.id, { number: doc.number, total: t.totalCents, lines, issued: Boolean(d.issue) });
  return doc;
}

/** The database's "this number is taken" answer (unique constraint on book_invoices.number). */
export function isUniqueNumberClash(e: unknown): boolean {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } } | null;
  const all = [x, x?.cause].filter(Boolean) as { code?: string; constraint?: string; message?: string }[];
  return all.some((c) => c.code === "23505" || c.constraint === "book_invoices_number_unique" || /book_invoices_number_unique|duplicate key/i.test(c.message ?? ""));
}

async function insertDoc(d: NewDoc, number: string, due: string, t: { subtotalCents: number; totalCents: number }, discount: number, tax: number, userId: number | null): Promise<Invoice> {
  const [doc] = await db
    .insert(schema.bookInvoices)
    .values({
      kind: d.kind,
      number,
      customerName: d.customerName.trim(),
      customerId: d.customerId ?? null,
      customerEmail: d.customerEmail?.trim() || null,
      customerPhone: d.customerPhone?.trim() || null,
      billingAddress: d.billingAddress?.trim() || null,
      orderId: d.orderId ?? null,
      issueDate: d.issueDate,
      dueDate: due,
      termsDays: d.termsDays ?? null,
      subtotalCents: t.subtotalCents,
      discountCents: discount,
      taxCents: tax,
      amountCents: t.totalCents,
      depositRequiredCents: d.depositRequiredCents ?? 0,
      taxExempt: d.taxExempt ?? false,
      exemptCertNo: d.exemptCertNo ?? null,
      exemptFileId: d.exemptFileId ?? null,
      notes: d.notes?.trim() || null,
      // Deep check Nov 30 17:58 D21: only a credit note keeps "for invoice" (a quote saved with it showed "Accepted" and
      // could not become an invoice; an invoice has no related invoice)
      relatedInvoiceId: d.kind === "credit_note" ? (d.relatedInvoiceId ?? null) : null,
      status: d.issue ? "open" : "draft",
      sentAt: d.issue ? new Date() : null,
      createdBy: userId,
    })
    .returning();
  return doc;
}

/** Draft from a booking: its items and delivery fee as lines, its sales tax copied as charged. */
/** Books audit Dec 2, 2026: payment terms are a whole number of days, 0 to 365 (a negative or wrong value gave a due
 * date before the invoice date, or a page error). */
export function checkTermsDays(n: unknown): number {
  const v = n === null || n === undefined || n === "" ? 0 : Number(n);
  if (!Number.isInteger(v) || v < 0 || v > 365) throw new BooksError("Payment terms are a whole number of days, 0 to 365.");
  return v;
}

export async function docFromBooking(orderId: number, kind: DocKind, userId: number | null, termsDays = 0) {
  termsDays = checkTermsDays(termsDays);
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!o) throw new BooksError("Booking not found.");
  await loadWords();
  const items = await db
    .select({ qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, name: schema.products.name, productId: schema.products.id, categoryName: sql<string | null>`(SELECT c.name FROM categories c WHERE c.id = ${schema.products.categoryId})` })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(eq(schema.orderItems.orderId, orderId));
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)) : [];
  // Abraham, Nov 29, 2026: a one-and-a-half-day booking: all first-day items, then each item's second day
  // ("Wheel Thrill: Tue, Dec 1, 2026 – Second day (50% off)")
  const sd = secondDayItemLines(items.map((i) => ({ qty: i.qty, name: i.name, unitPriceCents: i.unit, categoryName: i.categoryName })), o);
  // Invoice design (Abraham, Nov 29, 2026, 12:23-12:56 AM ET, final): each item as "Category - Item" (Nov 28) with its
  // date under the name ("Mon, Nov 30, 2026"); every first-day item first, then each item's second-day line, each with
  // its own sub-line "{date} – Second day (50% off)" (ocean balls too, never one combined line). A booking priced as
  // two full days (Chanukah / Chol Hamoed, decisions 38 and 47): each item's second day at the full price, only its date.
  const { itemDisplayName } = await import("@/lib/item-name");
  const { addDays: addD } = await import("@/lib/dates");
  const nameOf = (i: { name: string; categoryName: string | null }) => word("invoice.rentalLine", { item: itemDisplayName(i.categoryName, i.name), date: lineDate(o.eventDate) });
  const sdName = (n: string) => {
    const i = items.find((x) => x.name === n);
    return i ? nameOf(i) : n;
  };
  const fullSecondDay = !sd && (o.offerDiscountCents ?? 0) < 0 && /^Closed day: 2 days$/.test((o.offerNote ?? "").trim()) && -(o.offerDiscountCents ?? 0) === items.reduce((n, i) => n + i.qty * i.unit, 0);
  const nextDay = addD(o.eventDate, 1);
  const secondFull = isShabbosOrYomTov(nextDay) ? null : nextDay;
  const lines: LineInput[] = [
    ...items.map((i) => ({ description: nameOf(i), qty: i.qty, unitCents: i.unit, productId: i.productId, detail: lineDate(o.eventDate), lineKind: "item" as const })),
    ...(sd ? sd.lines.map((l) => (l.cents % l.qty === 0 ? { description: sdName(l.name), qty: l.qty, unitCents: l.cents / l.qty, detail: sd.label, lineKind: "second_day" as const } : { description: `${l.qty} × ${sdName(l.name)}`, qty: 1, unitCents: l.cents, detail: sd.label, lineKind: "second_day" as const })) : []),
    // (no Shabbes or Yom Tov date on an invoice: Abraham has not approved one, Open decisions 30; the line then shows none)
    ...(fullSecondDay ? items.map((i) => ({ description: nameOf(i), qty: i.qty, unitCents: i.unit, productId: i.productId, detail: secondFull ? lineDate(secondFull) : null, lineKind: "item" as const })) : []),
    ...(o.deliveryFeeCents ? [{ description: word("receipt.delivery"), qty: 1, unitCents: o.deliveryFeeCents, lineKind: "delivery" as const }] : []),
    // Custom-amount services (Nov 26, 2026): each its own line by name (the note only when staff ticked it)
    ...(await (await import("@/lib/order-services")).listServices(orderId)).filter((s) => s.amountCents !== 0).map((s) => ({ description: s.showNoteOnReceipt && s.note ? `${s.name} (${s.note})` : s.name, qty: 1, unitCents: s.amountCents, ...(s.amountCents < 0 ? { lineKind: "discount" as const } : {}) })),
    // Mutze Shabbes price over 100 percent, Thursday to Sunday, a closed day (Nov 28, 2026): the offer adds to the
    // rentals, so it is its own line by its name (an invoice discount can't be negative; it used to refuse the draft)
    ...((o.offerDiscountCents ?? 0) < 0 && !sd && !fullSecondDay ? [{ description: writtenShabbos(extraLineLabel(o.offerNote)), qty: 1, unitCents: -(o.offerDiscountCents ?? 0) }] : []), // "Second day (50% off)" (Abraham, Nov 28, 2026)
  ];
  let offerOff = Math.max(0, o.offerDiscountCents ?? 0); // the extra (a negative offer) is its own line above
  // Deep check Nov 29 03:00 T9: the invoice adds up to the booking's total, like the pay page (an Owner custom charge with
  // no item lines, or a total set by hand): the rest is one "Rentals" line (more) or comes off as discount (less); before,
  // the invoice showed less than the booking, and every Send invoice voided it and made another
  {
    const total = o.totalCents ?? o.subtotalCents;
    const shown = lines.reduce((n, l) => n + l.qty * l.unitCents, 0) - offerOff + (o.taxCents ?? 0);
    if (o.totalCents !== null && shown !== total) {
      if (total > shown) lines.push({ description: "Rentals", qty: 1, unitCents: total - shown });
      else offerOff += shown - total;
    }
  }
  const poLine = (await import("@/lib/po-number")).poInvoiceLine((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, (o as { poNumber?: string | null }).poNumber);
  return createDoc(
    {
      kind,
      customerName: c?.name || "Customer",
      customerId: c?.id ?? null,
      customerEmail: c?.email ?? null,
      customerPhone: c?.phone ?? null,
      billingAddress: o.deliveryAddress,
      orderId,
      issueDate: todayISO(),
      termsDays,
      lines,
      // Deep check 0600 M28 (Nov 27, 2026): the booking's offer discount comes off the invoice too (its total was higher
      // than the order's)
      discountCents: offerOff,
      // Mutze Shabbes price (Nov 28, 2026): the invoice names it, e.g. "Mutze Shabbes price (75% of one-day price)"
      // Payments A74 (Dec 3, 2026): the customer's PO number on the invoice, only while PO Number on Orders is On and its
      // label words are approved (poInvoiceLine is null otherwise: as today)
      ...((): { notes?: string } => {
        const mutze = offerOff > 0 && /^Mutze Shabbes price \(/.test(o.offerNote ?? "") ? writtenShabbos(`${BREAKDOWN_LABELS.discount}: ${o.offerNote}`) : "";
        const notes = [mutze, poLine].filter(Boolean).join("\n");
        return notes ? { notes } : {};
      })(),
      taxCents: o.taxCents,
      // Tax exempt order (Abraham, Nov 26 / Nov 29, 2026): the invoice says so, with the exempt organization number
      taxExempt: Boolean((o as { taxExempt?: boolean }).taxExempt) || (o.taxCents === 0 && o.subtotalCents > 0),
      exemptCertNo: (o as { exemptNumber?: string | null }).exemptNumber ?? null,
      exemptFileId: (o as { exemptFileId?: number | null }).exemptFileId ?? null,
    },
    userId,
  );
}

/** D7: an entry recorded on an earlier, voided invoice of the same booking (replaced after the booking changed). */
function replacedInvoiceOf(orderId: number) {
  return sql`${schema.bookEntries.invoiceId} IN (SELECT id FROM book_invoices WHERE order_id = ${orderId} AND kind = 'invoice' AND status = 'void')`;
}

/**
 * A cancelled booking's invoice (Books audit Dec 2, 2026; Abraham's open question, parked): cancelling a booking does
 * not void its invoice, so the customer's invoice shows its whole total due with an Unpaid badge. Owner choice
 * invoiceCancelledBooking: "asToday" (the starting value: exactly as now) or "nothingOwed" (balance due $0.00 and a grey
 * badge). Draft: the badge word is new customer wording, so the choice changes nothing until Abraham approves it.
 */
export const CANCELLED_INVOICE_APPROVED = false;
export const CANCELLED_BADGE_DRAFT = "Cancelled";
/** BK-03 draft words (shown only once Abraham approves). */
export const CANCELLED_VOID_BADGE_DRAFT = "Void";
export const CANCELLED_CREDIT_NOTE_DRAFT = "Credit note for the amount paid";
export const CANCELLED_REFUND_DUE_DRAFT = "Refund due";
export const CANCELLED_INVOICE_MODES = ["nothingOwed", "voidCredit", "refundDue"] as const;
export type CancelledInvoiceMode = (typeof CANCELLED_INVOICE_MODES)[number];
/** BK-03 (Dec 3, 2026): the Owner's choice in force (null = as today); only once Abraham approves the words. */
export const cancelledInvoiceMode = (v: unknown, approved = CANCELLED_INVOICE_APPROVED): CancelledInvoiceMode | null => (approved && (CANCELLED_INVOICE_MODES as readonly unknown[]).includes(v) ? (v as CancelledInvoiceMode) : null);
/** Books audit (Dec 4, 2026): Abraham's approval of the cancelled booking words (Books Options, Document Words Approved: cancelled). */
export async function cancelledWordsApproved(): Promise<boolean> {
  return CANCELLED_INVOICE_APPROVED || (await (await import("@/lib/books-documents")).wordsApproved("cancelled"));
}
export const cancelledInvoiceZero = (v: unknown, approved = CANCELLED_INVOICE_APPROVED) => cancelledInvoiceMode(v, approved) !== null;
/**
 * BK-03: a cancelled booking's invoice under each choice. "nothingOwed": $0.00 due. "voidCredit": the invoice reads as
 * void, with a credit note for what was paid (balance $0.00). "refundDue": the balance shows the refund due (below zero)
 * when money was paid. "Still owed" (money owed to you) is never below zero, the same for every choice.
 */
export function cancelledInvoiceView(mode: CancelledInvoiceMode, amountCents: number, paidCents: number, creditCents: number, o?: { status: string; total: number | null; sub: number }) {
  if (mode === "voidCredit") return { balanceCents: 0, creditNoteCents: Math.max(0, paidCents), refundDueCents: 0 };
  if (mode === "refundDue") return { balanceCents: paidCents > 0 ? -paidCents : 0, creditNoteCents: 0, refundDueCents: Math.max(0, paidCents) };
  return { balanceCents: invoiceOwed(amountCents, paidCents, creditCents, o) - paidCents - creditCents, creditNoteCents: 0, refundDueCents: 0 };
}

/**
 * Decided item B13 (invoice design, final Nov 30, 2026): no street address, no terms line, no footer (the default,
 * kept). The alternatives, each Off to start (Books Options): a street address line the Owner types; the terms line
 * (draft words, shown only once Abraham approves them and the terms page is live); a footer the Owner types.
 */
export const INVOICE_TERMS_LINE_APPROVED = false;
export const INVOICE_TERMS_LINE_DRAFT = "Rental terms: hupupattractions.com/terms";
export async function invoiceExtras(termsApprovedIn?: boolean) {
  const { booksOptionNow } = await import("@/lib/books-options");
  const termsApproved = termsApprovedIn ?? (INVOICE_TERMS_LINE_APPROVED || (await (await import("@/lib/books-documents")).wordsApproved("termsline")));
  const street = (await booksOptionNow("booksInvoiceStreet")).trim();
  const terms = termsApproved && (await booksOptionNow("booksInvoiceTermsLine")) === "show" ? INVOICE_TERMS_LINE_DRAFT : "";
  const footer = (await booksOptionNow("booksInvoiceFooter")).trim();
  return { street, terms, footer };
}

export async function docDetail(id: number, approvedIn?: boolean) {
  const approved = approvedIn ?? (await cancelledWordsApproved());
  const [doc] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id));
  if (!doc) return null;
  const lines = await db.select().from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, id)).orderBy(asc(schema.bookInvoiceLines.sortOrder));
  // Deep check Nov 29 S48: an invoice made from a booking also counts the booking's own payments and refunds (they are
  // booked by the order, not the invoice), so a paid booking's invoice never says "Paid $0.00" with the whole total due.
  // Only entries with no invoice of their own, so nothing is counted twice; a credit note or quote counts none.
  const payments = await db
    .select()
    .from(schema.bookEntries)
    .where(
      doc.kind === "invoice" && doc.orderId
        ? or(eq(schema.bookEntries.invoiceId, id), and(or(isNull(schema.bookEntries.invoiceId), replacedInvoiceOf(doc.orderId)), eq(schema.bookEntries.orderId, doc.orderId), inArray(schema.bookEntries.kind, ["income", "refund"])))
        : eq(schema.bookEntries.invoiceId, id),
    )
    .orderBy(asc(schema.bookEntries.entryDate));
  const credits = doc.kind === "invoice" ? await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "credit_note"), eq(schema.bookInvoices.relatedInvoiceId, id), eq(schema.bookInvoices.status, "open"))) : [];
  const paidCents = payments.reduce((s, p) => s + (p.kind === "refund" ? -p.amountCents : p.amountCents), 0);
  const creditCents = credits.reduce((s, c) => s + c.amountCents, 0);
  // A cancelled booking's invoice (Books audit Dec 2, 2026, parked): as today (its own balance, Paid / Unpaid badge)
  // unless the Owner picks "nothing more owed" AND Abraham has approved the badge word (CANCELLED_INVOICE_APPROVED)
  const order = doc.kind === "invoice" && doc.orderId ? (await ordersForInvoices([doc.orderId])).get(doc.orderId) : undefined;
  const mode = order?.status === "CANCELLED" ? cancelledInvoiceMode((await (await import("@/lib/settings")).getSettings()).invoiceCancelledBooking, approved) : null;
  const cancelled = mode !== null;
  const view = mode && doc.kind === "invoice" ? cancelledInvoiceView(mode, doc.amountCents, paidCents, creditCents, order) : null;
  const balanceCents = doc.kind === "invoice" ? (view ? view.balanceCents : doc.amountCents - paidCents - creditCents) : 0;
  const extras = await invoiceExtras();
  // New plan A435-A444 (Dec 3, 2026): how the document looks (Books Options; today's look while they are empty)
  const docView = await (await import("@/lib/books-documents")).docView(doc);
  return { docView, doc, lines, payments, credits, paidCents, creditCents, balanceCents, cancelled, cancelledMode: mode, extras, creditNoteCents: view?.creditNoteCents ?? 0, refundDueCents: view?.refundDueCents ?? 0, status: displayStatus(doc, paidCents, creditCents) };
}

export function displayStatus(doc: Invoice, paidCents: number, creditCents: number, today = todayISO()): DisplayStatus {
  if (doc.status === "void") return "Void";
  if (doc.status === "draft") return "Draft";
  if (doc.manualStatus === "disputed") return "Disputed";
  if (doc.manualStatus === "written_off") return "Written off";
  if (doc.manualStatus === "refunded") return "Refunded";
  if (doc.kind === "quote") return doc.relatedInvoiceId ? "Accepted" : "Sent";
  if (doc.kind === "credit_note") return "Issued";
  const balance = doc.amountCents - paidCents - creditCents;
  if (balance <= 0) return "Paid";
  if (paidCents + creditCents > 0) return doc.dueDate < today ? "Overdue" : "Partially paid";
  return doc.dueDate < today ? "Overdue" : "Sent";
}

export async function listDocs(kind?: DocKind, approvedIn?: boolean) {
  const approved = approvedIn ?? (await cancelledWordsApproved());
  // Deep check Nov 30 06:00 A25: the latest 200 of this kind (the kind was filtered after the 200, so quotes could crowd
  // out invoices), plus every draft and every issued invoice not paid in full, however old, so it can still be paid.
  // Books audit Dec 2, 2026: a refund on the invoice counts against what was paid (as invoicePaidCents does); it was
  // added, so an old invoice paid and then partly refunded dropped off the list with money due again
  const ofKind = kind ? eq(schema.bookInvoices.kind, kind) : undefined;
  const latest = await db.select().from(schema.bookInvoices).where(ofKind).orderBy(desc(schema.bookInvoices.id)).limit(200);
  const stillOpen = await db
    .select()
    .from(schema.bookInvoices)
    .where(and(ofKind, or(eq(schema.bookInvoices.status, "draft"), and(eq(schema.bookInvoices.status, "open"), sql`${schema.bookInvoices.amountCents} > COALESCE((SELECT SUM(CASE WHEN e.kind = 'refund' THEN -e.amount_cents ELSE e.amount_cents END) FROM book_entries e WHERE e.invoice_id = ${schema.bookInvoices.id}), 0)`))))
    .orderBy(desc(schema.bookInvoices.id));
  const seen = new Set(latest.map((d) => d.id));
  const list = [...latest, ...stillOpen.filter((d) => !seen.has(d.id))].sort((a, b) => b.id - a.id);
  const ids = list.map((d) => d.id);
  const paid = await invoicePaidCents(ids); // S48 second half: a booking's own payments count, as on the invoice page
  const credits = await creditsFor(ids);
  const orders = await ordersForInvoices(list.filter((d) => d.kind === "invoice").map((d) => d.orderId));
  const mode = cancelledInvoiceMode((await (await import("@/lib/settings")).getSettings()).invoiceCancelledBooking, approved); // BK-03: as the invoice page
  return list.map((d) => {
    const p = paid.get(d.id) ?? 0;
    const c = credits.get(d.id) ?? 0;
    const o = d.orderId != null ? orders.get(d.orderId) : undefined;
    const owed = invoiceOwed(d.amountCents, p, c, o); // B43, as money owed to you
    const bal = mode && o?.status === "CANCELLED" ? cancelledInvoiceView(mode, d.amountCents, p, c, o).balanceCents : owed - p - c;
    return { ...d, paidCents: p, creditCents: c, balanceCents: d.kind === "invoice" && d.status === "open" ? bal : 0, display: displayStatus(d, p, c) };
  });
}

export async function issueDoc(id: number, userId: number | null) {
  const [d] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id));
  if (!d || d.status !== "draft") throw new BooksError("Only a draft can be issued.");
  if (d.kind === "credit_note") {
    // Deep check Nov 30 11:58 B4: drafts are not counted when a credit note is made, so two drafts could each pass and
    // together credit more than the invoice. Issuing checks again, under a lock on that invoice (two at once: one waits).
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`credit-note-issue:${d.relatedInvoiceId}`}))`);
      const [inv] = d.relatedInvoiceId ? await tx.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, d.relatedInvoiceId)) : [];
      if (!inv || inv.kind !== "invoice" || inv.status !== "open") throw new BooksError("Credit notes apply to an issued invoice.");
      const r = await tx.execute(sql`SELECT coalesce(sum(amount_cents), 0)::int AS cents FROM book_invoices WHERE kind = 'credit_note' AND status = 'open' AND related_invoice_id = ${inv.id}`);
      const credited = Number((r.rows[0] as { cents: number } | undefined)?.cents ?? 0);
      if (credited + d.amountCents > inv.amountCents) {
        throw new BooksError(`This credit note would credit more than the invoice total: ${money(credited)} is already credited on ${inv.number ?? "the invoice"} of ${money(inv.amountCents)}. Lower this credit note, or cancel it.`);
      }
      const [done] = await tx.update(schema.bookInvoices).set({ status: "open", sentAt: new Date() }).where(and(eq(schema.bookInvoices.id, id), eq(schema.bookInvoices.status, "draft"))).returning({ id: schema.bookInvoices.id });
      if (!done) throw new BooksError("Only a draft can be issued.");
    });
  } else {
    await db.update(schema.bookInvoices).set({ status: "open", sentAt: new Date() }).where(eq(schema.bookInvoices.id, id));
  }
  await bookAudit(userId, "invoice_issued", "book_invoice", id, { number: d.number });
}

export async function setManualStatus(id: number, status: (typeof MANUAL_STATUSES)[number] | null, reason: string, userId: number | null) {
  const [d] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id));
  if (!d || d.status !== "open" || d.kind !== "invoice") throw new BooksError("Only an issued invoice can be marked this way.");
  if (status && !reason.trim()) throw new BooksError("Say why.");
  await db.update(schema.bookInvoices).set({ manualStatus: status }).where(eq(schema.bookInvoices.id, id));
  await bookAudit(userId, "invoice_status_set", "book_invoice", id, { before: d.manualStatus, after: status, reason });
}

/**
 * Deep check Nov 30 06:00 A24: a button pressed twice (Turn into an invoice, Invoice from a booking) made two documents.
 * The first press claims `key` for `seconds`; a second press in that time is refused. `make` runs once; if it fails
 * the claim is let go, so a retry works.
 */
export async function makeOnce<T>(key: string, seconds: number, userId: number | null, make: () => Promise<T>): Promise<T> {
  // Books deep check B-19 (Dec 3, 2026): the claim is in action_claims (the activity log is never deleted from)
  const { claimKey, releaseClaim } = await import("@/lib/action-claims");
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
    return claimKey(tx, `books.make:${key}`, seconds);
  });
  if (!claim) throw new BooksError("This was just done (the button was pressed twice). Refresh the page to see it.");
  try {
    return await make();
  } catch (e) {
    await releaseClaim(claim);
    throw e;
  }
}

/** Turn a sent quote into a draft invoice (same lines and amounts); the quote shows Accepted. */
export async function quoteToInvoice(id: number, userId: number | null) {
  const [done] = await db.select({ inv: schema.bookInvoices.relatedInvoiceId }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, id));
  if (done?.inv) throw new BooksError("This quote already became an invoice.");
  return makeOnce(`quote-to-invoice:${id}`, 120, userId, () => quoteToInvoiceOnce(id, userId));
}
/**
 * Books Spec P2-11 (Dec 3, 2026): Books Options, "Quotes Expire": "" (today) a quote never expires; "dueDate": a quote
 * is good until its due date; after that it shows Expired and does not become an invoice (make a new quote).
 */
export async function quoteExpiryOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksQuoteExpiry")) === "dueDate";
}

async function quoteToInvoiceOnce(id: number, userId: number | null) {
  const q = await docDetail(id);
  if (!q || q.doc.kind !== "quote" || q.doc.status !== "open") throw new BooksError("Only a sent quote can become an invoice.");
  if (q.doc.dueDate < todayISO() && (await quoteExpiryOn())) throw new BooksError(`This quote expired on ${q.doc.dueDate}. Make a new quote with today's prices.`);
  if (q.doc.relatedInvoiceId) throw new BooksError("This quote already became an invoice.");
  const inv = await createDoc(
    {
      kind: "invoice",
      customerName: q.doc.customerName,
      customerId: q.doc.customerId,
      customerEmail: q.doc.customerEmail,
      customerPhone: q.doc.customerPhone,
      billingAddress: q.doc.billingAddress,
      orderId: q.doc.orderId,
      issueDate: todayISO(),
      termsDays: q.doc.termsDays,
      // Books audit (Dec 1, 2026): each line's date and kind, and the exempt organization number and file, as the quote
      // showed them (they were dropped: no item dates, and a tax exempt invoice without its exempt number)
      lines: q.lines.map((l) => ({ description: l.description, qty: l.qty, unitCents: l.unitCents, productId: l.productId, detail: l.detail, lineKind: l.lineKind as LineInput["lineKind"] })),
      discountCents: q.doc.discountCents,
      taxCents: q.doc.taxCents,
      taxExempt: q.doc.taxExempt,
      exemptCertNo: q.doc.exemptCertNo,
      exemptFileId: q.doc.exemptFileId,
      depositRequiredCents: q.doc.depositRequiredCents,
      notes: q.doc.notes,
    },
    userId,
  );
  await db.update(schema.bookInvoices).set({ relatedInvoiceId: inv.id }).where(eq(schema.bookInvoices.id, id));
  await bookAudit(userId, "quote_accepted", "book_invoice", id, { invoice: inv.id });
  return inv;
}

/** Customer statement: every issued invoice, credit and payment for this customer, with a running balance. */
/**
 * Books audit Dec 2, 2026 (capitals style guide): the customer statement showed the stored method code ("zelle",
 * "cash"); it now shows the word with its capital ("Zelle", "Cash"). Only the capitals change. The phone card
 * payment's code (sola_phonepay) has no customer word yet: the draft "Card by phone" shows only once Abraham approves it.
 */
export const STATEMENT_PHONE_CARD_APPROVED = false;
export const STATEMENT_PHONE_CARD_DRAFT = "Card by phone";
export function statementMethod(m: string, approved = STATEMENT_PHONE_CARD_APPROVED, word = STATEMENT_PHONE_CARD_DRAFT): string {
  // BK-04: the word picked under Books Options, Name for Card Payments by Phone ("" = the code, as today)
  if (m === "sola_phonepay") return approved && word ? word : m;
  return /^[a-z]+$/.test(m) ? m[0].toUpperCase() + m.slice(1) : m;
}

export async function statement(customerName: string, approvedIn?: boolean, phoneWordApprovedIn?: boolean) {
  const approved = approvedIn ?? (await cancelledWordsApproved());
  const phoneWordApproved = phoneWordApprovedIn ?? (STATEMENT_PHONE_CARD_APPROVED || (await (await import("@/lib/books-documents")).wordsApproved("phonecard")));
  const phoneWord = await (await import("@/lib/books-options")).phoneCardWordNow();
  // Books audit Dec 3, 2026: the customer's invoices by name in any capitals and spacing ("Cohen Family", "cohen  family "
  // were two statements, each with part of the balance)
  const wanted = customerName.trim().replace(/\s+/g, " ").toLowerCase();
  const docs = (await db.select().from(schema.bookInvoices).where(sql`lower(regexp_replace(btrim(${schema.bookInvoices.customerName}), '[[:space:]]+', ' ', 'g')) = ${wanted}`)).filter((d) => d.status === "open" && d.kind !== "quote");
  // Books audit Dec 2, 2026 (parked with the invoice page): once Abraham approves "nothing more owed" for a cancelled
  // booking's invoice, the statement follows the invoice page (it would still show the whole total due). Until then,
  // and with the Owner's choice on "as today", nothing changes. No new words.
  const owedNow = new Map<number, number>();
  const stMode = cancelledInvoiceMode((await (await import("@/lib/settings")).getSettings()).invoiceCancelledBooking, approved);
  if (stMode) {
    const ords = await ordersForInvoices(docs.map((d) => (d.kind === "invoice" ? d.orderId : null)));
    const gone = docs.filter((d) => d.kind === "invoice" && d.orderId != null && ords.get(d.orderId)?.status === "CANCELLED");
    if (gone.length) {
      const paid = await invoicePaidCents(gone.map((d) => d.id));
      const cred = await creditsFor(gone.map((d) => d.id));
      // BK-03: the invoice's line on the statement is what makes its balance match the invoice page
      for (const d of gone) {
        const p = paid.get(d.id) ?? 0;
        const c = cred.get(d.id) ?? 0;
        owedNow.set(d.id, cancelledInvoiceView(stMode, d.amountCents, p, c, ords.get(d.orderId!)).balanceCents + p + c);
      }
    }
  }
  const invIds = docs.filter((d) => d.kind === "invoice").map((d) => d.id);
  // Deep check Nov 29 08:58 D4 (S48 / U1 rule): an invoice made from a booking also counts that booking's own payments
  // and refunds (booked by the order, with no invoice of their own), as the invoice page and the invoice list do
  const orderIds = docs.filter((d) => d.kind === "invoice" && d.orderId != null).map((d) => d.orderId as number);
  const pays = invIds.length
    ? await db
        .select()
        .from(schema.bookEntries)
        .where(
          or(
            inArray(schema.bookEntries.invoiceId, invIds),
            orderIds.length
              ? and(
                  or(isNull(schema.bookEntries.invoiceId), sql`${schema.bookEntries.invoiceId} IN (SELECT v.id FROM book_invoices v WHERE v.order_id = ${schema.bookEntries.orderId} AND v.kind = 'invoice' AND v.status = 'void')`),
                  inArray(schema.bookEntries.orderId, orderIds),
                  inArray(schema.bookEntries.kind, ["income", "refund"]),
                )
              : undefined,
          ),
        )
    : [];
  const rows = [
    ...docs.map((d) => ({ date: d.issueDate, ref: d.number ?? `#${d.id}`, what: d.kind === "invoice" ? "Invoice" : "Credit note", cents: d.kind === "invoice" ? (owedNow.get(d.id) ?? d.amountCents) : -d.amountCents })),
    ...pays.map((p) => ({ date: p.entryDate, ref: `Payment #${p.id}`, what: `${p.kind === "refund" ? "Refund" : "Payment"}${p.method ? ` (${statementMethod(p.method, phoneWordApproved, phoneWord)}${p.checkNo ? ` #${p.checkNo}` : ""})` : ""}`, cents: p.kind === "refund" ? p.amountCents : -p.amountCents })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
  let bal = 0;
  return rows.map((r) => ((bal += r.cents), { ...r, balanceCents: bal }));
}

/**
 * Books deep check B-27 (Dec 3, 2026): a late fee on an overdue invoice, only when the Owner presses "Add Late Fee"
 * (never by itself), with "Late Fee on Overdue Invoices" set (Off to start), e.g. "25.00 after 30 days" or "1.5% after
 * 30 days". It is a new draft invoice for the customer (the overdue invoice is never changed), once per invoice; the
 * Owner checks it and issues it.
 */
export function parseLateFee(raw: unknown): { cents?: number; percent?: number; days: number } | null {
  const m = /^\s*(?:(\d{1,4}(?:\.\d{1,2})?)|(\d{1,2}(?:\.\d{1,2})?)%)\s+after\s+(\d{1,3})\s+days?\s*$/i.exec(String(raw ?? ""));
  if (!m) return null;
  const days = Number(m[3]);
  if (m[1]) return Number(m[1]) > 0 ? { cents: Math.round(Number(m[1]) * 100), days } : null;
  return Number(m[2]) > 0 && Number(m[2]) <= 25 ? { percent: Number(m[2]), days } : null;
}

export async function addLateFee(invoiceId: number, userId: number | null, today = todayISO()) {
  const { booksOptionNow } = await import("@/lib/books-options");
  const rule = parseLateFee(await booksOptionNow("booksLateFee"));
  if (!rule) throw new BooksError("Late fees are off. Set them in Bookkeeping, Settings, Books Options.");
  const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, invoiceId));
  if (!inv || inv.kind !== "invoice" || inv.status !== "open") throw new BooksError("Late fees are added only to an issued invoice.");
  const open = (await openInvoices()).find((x) => x.id === invoiceId);
  const balance = open?.balanceCents ?? 0;
  if (balance <= 0) throw new BooksError("This invoice is paid.");
  if (!inv.dueDate || addDays(inv.dueDate, rule.days) > today) throw new BooksError(`A late fee can be added ${rule.days} days after the due date (${inv.dueDate ?? "not set"}).`);
  const marker = `Late fee on ${inv.number ?? `invoice ${inv.id}`}`;
  const [already] = await db.select({ number: schema.bookInvoices.number }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.notes, marker), sql`${schema.bookInvoices.status} <> 'void'`)).limit(1);
  if (already) throw new BooksError(`A late fee was already added for this invoice${already.number ? ` (${already.number})` : " (a draft)"}.`);
  const cents = rule.cents ?? Math.round((balance * (rule.percent ?? 0)) / 100);
  return makeOnce(`late-fee:${invoiceId}`, 30, userId, () =>
    createDoc({ kind: "invoice", customerName: inv.customerName, customerId: inv.customerId, customerEmail: inv.customerEmail, customerPhone: inv.customerPhone, billingAddress: inv.billingAddress, issueDate: today, termsDays: 0, lines: [{ description: marker, qty: 1, unitCents: cents }], notes: marker }, userId),
  );
}

/**
 * B-27: the statement email. Draft until Abraham approves the exact words (STATEMENT_EMAIL_APPROVED); while a draft,
 * the statement page shows the words and no button sends anything.
 */
export const STATEMENT_EMAIL_APPROVED = false; // the starting value; Abraham approves the words on Settings, New Plan Words

/** Books audit (Dec 4, 2026): the approved statement email words, or null while not approved (no button, nothing sent). */
export async function statementEmailWords(): Promise<{ subject: string; message: string } | null> {
  const { approvedWords } = await import("@/lib/draft-words");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return approvedWords("statementEmail", st);
}

/**
 * B-27 (parked, built around Abraham's open question): email a customer their statement with the approved words, to the
 * email on their newest invoice. There is no customer statement page yet, so approved words with {link} are refused.
 * Held on Shabbos and Yom Tov (goes out by itself right after). Logged ("statement.emailed").
 */
export async function sendStatementEmail(customerName: string, userId: number | null, now = new Date()): Promise<{ to: string; held: Date | null }> {
  const words = await statementEmailWords();
  if (!words) throw new BooksError("The statement email words are not approved yet (Settings, New Plan Words). Nothing was sent.");
  if (/\{link\}/.test(words.subject + words.message)) throw new BooksError("There is no customer statement page to link to yet. Approve words without {link} to send the balance only.");
  const name = customerName.trim().replace(/\s+/g, " ");
  if (!name) throw new BooksError("Choose a customer.");
  const rows = await statement(name);
  const balance = rows.at(-1)?.balanceCents ?? 0;
  const [inv] = await db.select({ email: schema.bookInvoices.customerEmail, name: schema.bookInvoices.customerName }).from(schema.bookInvoices).where(and(sql`lower(regexp_replace(btrim(${schema.bookInvoices.customerName}), '[[:space:]]+', ' ', 'g')) = ${name.toLowerCase()}`, sql`coalesce(${schema.bookInvoices.customerEmail}, '') <> ''`)).orderBy(desc(schema.bookInvoices.id)).limit(1);
  const to = (inv?.email ?? "").trim();
  if (!to) throw new BooksError("No email address on this customer's invoices. Add it to an invoice, then send again.");
  const { formatMoney } = await import("@/lib/money");
  const shown = (inv?.name ?? name).trim(); // the name as written on the invoices
  const fill = (w: string) => w.replace(/\{name\}/g, shown).replace(/\{balance\}/g, balance < 0 ? `-${formatMoney(-balance)}` : formatMoney(balance));
  const { sendOrHoldInvoiceEmail } = await import("@/lib/invoice-send");
  const { held } = await sendOrHoldInvoiceEmail({ to, subject: fill(words.subject), body: fill(words.message), userId, now });
  await db.insert(schema.auditLog).values({ userId, action: "statement.emailed", entityType: "customer_statement", entityId: name.slice(0, 200), after: { to, balanceCents: balance, held: held?.toISOString() ?? null } });
  return { to, held };
}
export const STATEMENT_EMAIL_DRAFT = {
  subject: "Your statement from Hup Up Attractions",
  body: (name: string, balance: string, link: string) => `Hello ${name},\n\nHere is your statement from Hup Up Attractions. The balance due is ${balance}.\n\nYou can view and print it here:\n${link}\n\nThank you,\nHup Up Attractions\n(845) 777-7585`,
};
