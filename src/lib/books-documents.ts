import { isDbId } from "@/lib/db-id";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan items approved Dec 3, 2026, 2:52 PM ET (Complete Rental System, Appendix A, p38): how invoices, quotes and
 * credit notes look. Each is a Books Option, Off to start (empty = the invoice exactly as today):
 *  - A435 "Document Prices and Quantities": hide the Qty and Price columns (each line's amount and the totals stay).
 *  - A436 "Document Line Details": hide the small line under each item (its date or second-day note).
 *  - A439 "Document Event Details": the booking's guest count and event type under Bill To (draft words).
 *  - A440 "Document Sender": the name of the staff member who made the document (draft words).
 *  - A442 "Document Custom Fields": the Owner's own fields (Label: value, one per line) printed on every document, and
 *    lines added to one document on its Admin page. The Owner writes these words himself.
 *  - A444 "Document Language": Spanish or French documents (draft translations).
 * Customer words that are new here are DRAFT: they show only once Abraham approves them in Books Options,
 * "Document Words Approved" (Owner only), which lists the approved groups (event, sender, terms, es, fr). Until then the
 * document stays as today even when its option is chosen. Nothing here sends anything.
 */

export const DOC_DRAFT_WORDS = {
  event: { guests: "Guests: {guests}", eventType: "Event: {eventType}" },
  sender: { preparedBy: "Prepared by {name}" },
  terms: { termsNet: "Terms: Net {days}", termsReceipt: "Terms: Due on receipt" },
} as const;

/** Draft translations of the invoice words (Settings > Wording keys). Business name, phone, website, email and the
 *  tagline (Abraham's own words) are never translated. Waiting on Abraham's approval of the exact words. */
export const DOC_TRANSLATIONS: Record<"es" | "fr", Record<string, string>> = {
  es: {
    "invoice.badgePaid": "Pagada",
    "invoice.badgeUnpaid": "No pagada",
    "invoice.rentalsSubtotal": "Subtotal de alquileres",
    "invoice.titleInvoice": "Factura",
    "invoice.titleQuote": "Cotización",
    "invoice.titleCredit": "Nota de crédito",
    "invoice.date": "Fecha: {date}",
    "invoice.due": "Vence: {date}",
    "invoice.order": "Pedido {order}",
    "invoice.billTo": "Facturar a",
    "invoice.deliveryAddressHeading": "Dirección de Entrega",
    "invoice.itemsHeading": "Artículos",
    "invoice.taxExempt": "Exento de impuestos",
    "invoice.colDescription": "Artículo",
    "invoice.colQty": "Cant.",
    "invoice.colPrice": "Precio",
    "invoice.colAmount": "Importe",
    "invoice.rentalServices": "Servicios de alquiler",
    "invoice.subtotal": "Subtotal",
    "invoice.discount": "Descuento",
    "invoice.salesTax": "Impuesto sobre las ventas",
    "invoice.total": "Total",
    "invoice.deposit": "Depósito requerido",
    "invoice.paid": "Pagado",
    "invoice.credits": "Créditos",
    "invoice.balanceDue": "Total a pagar",
    guests: "Invitados: {guests}",
    eventType: "Evento: {eventType}",
    preparedBy: "Preparado por {name}",
    termsNet: "Condiciones: neto {days} días",
    termsReceipt: "Condiciones: pago al recibir",
  },
  fr: {
    "invoice.badgePaid": "Payée",
    "invoice.badgeUnpaid": "Non payée",
    "invoice.rentalsSubtotal": "Sous-total des locations",
    "invoice.titleInvoice": "Facture",
    "invoice.titleQuote": "Devis",
    "invoice.titleCredit": "Avoir",
    "invoice.date": "Date : {date}",
    "invoice.due": "Échéance : {date}",
    "invoice.order": "Commande {order}",
    "invoice.billTo": "Facturer à",
    "invoice.deliveryAddressHeading": "Adresse de Livraison",
    "invoice.itemsHeading": "Articles",
    "invoice.taxExempt": "Exonéré de taxe",
    "invoice.colDescription": "Article",
    "invoice.colQty": "Qté",
    "invoice.colPrice": "Prix",
    "invoice.colAmount": "Montant",
    "invoice.rentalServices": "Services de location",
    "invoice.subtotal": "Sous-total",
    "invoice.discount": "Remise",
    "invoice.salesTax": "Taxe de vente",
    "invoice.total": "Total",
    "invoice.deposit": "Acompte demandé",
    "invoice.paid": "Payé",
    "invoice.credits": "Crédits",
    "invoice.balanceDue": "Total dû",
    guests: "Invités : {guests}",
    eventType: "Événement : {eventType}",
    preparedBy: "Préparé par {name}",
    termsNet: "Conditions : net {days} jours",
    termsReceipt: "Conditions : payable à réception",
  },
};

export const APPROVAL_GROUPS = ["event", "sender", "terms", "es", "fr", "cancelled", "termsline", "phonecard"] as const;
export type ApprovalGroup = (typeof APPROVAL_GROUPS)[number];

/**
 * Books audit (Dec 4, 2026): Abraham's approval of one group of draft words, from Books Options, Document Words Approved.
 * "cancelled", "termsline" and "phonecard" replace approvals that were fixed to false in the code
 * (CANCELLED_INVOICE_APPROVED, INVOICE_TERMS_LINE_APPROVED, STATEMENT_PHONE_CARD_APPROVED, kept as the starting values).
 */
export async function wordsApproved(g: ApprovalGroup): Promise<boolean> {
  const { booksOptionNow } = await import("@/lib/books-options");
  return parseApproved(await booksOptionNow("booksDocWordsApproved")).groups.includes(g);
}

/** "event, es" → ["event", "es"]; an unknown word is an error (the option's check). */
export function parseApproved(v: string): { groups: ApprovalGroup[]; error: string | null } {
  const parts = v.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const bad = parts.filter((p) => !(APPROVAL_GROUPS as readonly string[]).includes(p));
  if (bad.length) return { groups: [], error: `Write only these words, separated by commas: ${APPROVAL_GROUPS.join(", ")}. Not known: ${bad.join(", ")}.` };
  return { groups: [...new Set(parts)] as ApprovalGroup[], error: null };
}

/** "Label: value" lines (up to 10, each up to 120 characters). */
export function parseFieldLines(v: string): { lines: { label: string; value: string }[]; error: string | null } {
  const rows = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (rows.length > 10) return { lines: [], error: "Up to 10 lines." };
  const lines: { label: string; value: string }[] = [];
  for (const r of rows) {
    const m = /^([^:]{1,40}):\s*(.{1,120})$/.exec(r);
    if (!m) return { lines: [], error: `Write each line like Permit number: 12345. Not understood: ${r.slice(0, 40)}` };
    lines.push({ label: m[1].trim(), value: m[2].trim() });
  }
  return { lines, error: null };
}

export const fill = (t: string, vars: Record<string, string> = {}) => t.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);

export type DocView = {
  hidePriceQty: boolean;
  hideDetails: boolean;
  topLines: string[];
  customLines: { label: string; value: string }[];
  lang: "" | "es" | "fr";
  /** A418: the item's photo by product (only when Document Item Photos is on) */
  photos?: Record<number, string>;
};

export const TODAY_VIEW: DocView = { hidePriceQty: false, hideDetails: false, topLines: [], customLines: [], lang: "" };

const DOC_FIELDS_KIND = "doc_fields";

/** The document options for one document (TODAY_VIEW while every option is empty). */
export async function docView(doc: { id: number; orderId: number | null; createdBy: number | null; kind?: string; termsDays?: number | null }): Promise<DocView> {
  const { booksOptionNow } = await import("@/lib/books-options");
  const approved = new Set(parseApproved(await booksOptionNow("booksDocWordsApproved")).groups);
  const langChoice = await booksOptionNow("booksDocLanguage");
  const lang: DocView["lang"] = (langChoice === "es" || langChoice === "fr") && approved.has(langChoice) ? langChoice : "";
  const t = (key: string, english: string, vars: Record<string, string>) => fill(lang ? (DOC_TRANSLATIONS[lang][key] ?? english) : english, vars);
  const topLines: string[] = [];
  if ((await booksOptionNow("booksDocEventInfo")) === "shown" && approved.has("event") && doc.orderId) {
    const [o] = await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, doc.orderId));
    const d = o?.d ?? {};
    if (String(d.guests ?? "").trim()) topLines.push(t("guests", DOC_DRAFT_WORDS.event.guests, { guests: String(d.guests).trim() }));
    if (String(d.eventType ?? "").trim()) topLines.push(t("eventType", DOC_DRAFT_WORDS.event.eventType, { eventType: String(d.eventType).trim() }));
  }
  if ((await booksOptionNow("booksDocSender")) === "shown" && approved.has("sender") && doc.createdBy) {
    const [u] = await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, doc.createdBy));
    if (u?.name?.trim()) topLines.push(t("preparedBy", DOC_DRAFT_WORDS.sender.preparedBy, { name: u.name.trim() }));
  }
  // A72 (named terms; draft words, group "terms"): an invoice says its terms by name; a quote or credit note does not
  if ((await booksOptionNow("booksDocNamedTerms")) === "shown" && approved.has("terms") && doc.kind === "invoice" && doc.termsDays != null) {
    topLines.push(doc.termsDays > 0 ? t("termsNet", DOC_DRAFT_WORDS.terms.termsNet, { days: String(doc.termsDays) }) : t("termsReceipt", DOC_DRAFT_WORDS.terms.termsReceipt, {}));
  }
  const customLines = (await booksOptionNow("booksDocCustomFields")) === "" ? [] : [...parseFieldLines(await booksOptionNow("booksDocCustomFields")).lines, ...(await docFields(doc.id))];
  const photos = (await booksOptionNow("booksDocItemPhotos")) === "shown" ? await itemPhotos(doc.id) : undefined;
  return {
    ...(photos ? { photos } : {}),
    hidePriceQty: (await booksOptionNow("booksDocPriceQty")) === "hidden",
    hideDetails: (await booksOptionNow("booksDocDescriptions")) === "hidden",
    topLines,
    customLines,
    lang,
  };
}

/** A442: the lines added to one document (Admin, the document's page). */
export async function docFields(invoiceId: number): Promise<{ label: string; value: string }[]> {
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, DOC_FIELDS_KIND), eq(schema.bookRecords.title, `Document ${invoiceId}`), eq(schema.bookRecords.status, "open")));
  return r ? parseFieldLines(String(r.details.lines ?? "")).lines : [];
}

export async function saveDocFields(invoiceId: number, text: string, userId: number | null) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  const { booksOptionNow } = await import("@/lib/books-options");
  if ((await booksOptionNow("booksDocCustomFields")) === "") throw new BooksError("Document custom fields are off. Books Options, Document Custom Fields, turns them on.");
  if (!isDbId(invoiceId)) throw new BooksError("Document not found.");
  const p = parseFieldLines(text);
  if (p.error) throw new BooksError(p.error);
  const [doc] = await db.select({ id: schema.bookInvoices.id }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, invoiceId));
  if (!doc) throw new BooksError("Document not found.");
  const title = `Document ${invoiceId}`;
  const [old] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, DOC_FIELDS_KIND), eq(schema.bookRecords.title, title)));
  const lines = p.lines.map((l) => `${l.label}: ${l.value}`).join("\n");
  if (old) await db.update(schema.bookRecords).set({ details: { lines }, status: "open" }).where(eq(schema.bookRecords.id, old.id));
  else await db.insert(schema.bookRecords).values({ kind: DOC_FIELDS_KIND, title, details: { lines }, createdBy: userId });
  await bookAudit(userId, "doc_fields_saved", "book_invoice", invoiceId, { before: { lines: String(old?.details.lines ?? "") }, after: { lines } });
  return p.lines;
}

/** A418 (Books Options "Document Item Photos", Off): each line's product photo, by product. */
async function itemPhotos(invoiceId: number): Promise<Record<number, string>> {
  const { inArray } = await import("drizzle-orm");
  const ids = [...new Set((await db.select({ p: schema.bookInvoiceLines.productId }).from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, invoiceId))).map((r) => r.p).filter((x): x is number => typeof x === "number"))];
  if (!ids.length) return {};
  const out: Record<number, string> = {};
  for (const p of await db.select({ id: schema.products.id, img: schema.products.imageUrl }).from(schema.products).where(inArray(schema.products.id, ids))) if (p.img) out[p.id] = p.img;
  return out;
}

/** A425: every quote still open with its good-until date, soonest first (expired ones first, marked). */
export async function quotesExpiring(today: string) {
  const { quoteExpiryOn } = await import("@/lib/invoices");
  if (!(await quoteExpiryOn())) return null;
  const { asc, isNull } = await import("drizzle-orm");
  const rows = await db
    .select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number, customer: schema.bookInvoices.customerName, goodUntil: schema.bookInvoices.dueDate, cents: schema.bookInvoices.amountCents })
    .from(schema.bookInvoices)
    .where(and(eq(schema.bookInvoices.kind, "quote"), eq(schema.bookInvoices.status, "open"), isNull(schema.bookInvoices.relatedInvoiceId)))
    .orderBy(asc(schema.bookInvoices.dueDate));
  return rows.map((r) => ({ ...r, expired: r.goodUntil < today }));
}
