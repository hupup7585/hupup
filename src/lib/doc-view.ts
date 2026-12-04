import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, invoices and quotes): document view options for the printed invoice,
 * quote and credit note (src/components/InvoiceDocument.tsx), the same in Admin and on the customer's own link. Each one
 * starts Off (or at "today"), and then the document is exactly as today.
 * - A418 docItemPhotosOn: each line's item photo on a printed quote
 * - A435 docHidePriceQtyOn: leave out the Quantity and Price columns (the Amount stays)
 * - A436 docHideLineDetailOn: leave out the small line under each item (its date or second-day note)
 * - A439 docShowEventOn: the guest count and event type from the order's event details
 * - A440 docShowSenderOn: the order's sales rep, or else the staff member who made the document
 * - A442 docPrintDetails: which of the Owner's equipment detail names print under each item (empty = none)
 * - A443 docAccentColor / docFontSize: a few safe looks from a fixed list (no free styling)
 * - A444 docLanguage: the document headings in Spanish or French. The translations are drafts: they show in Admin
 *   only, and on the customer's link only once Abraham approves them (Settings, New Plan Words).
 * New words a customer would read wait for Abraham's OK: the event and sender labels (Settings, New Plan Words) and DOC_LANGUAGE_DRAFT.
 * Nothing here sends, charges or deletes anything.
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;

/* The customer words for this part are settings now (Admin deep audit, Dec 4, 2026): a draft and Abraham's approved copy
   per line, edited on Settings, New Plan Words (src/lib/draft-words.ts, group "docView"). Customers see only the approved copy. */

/** A443: the only accent colors offered (hex, fixed here; never typed by staff). "today" = the navy of today. */
export const DOC_ACCENTS: Record<string, string> = { teal: "#0F766E", purple: "#6D28D9", green: "#13895C", red: "#C83A2F" };
export const DOC_ACCENT_CHOICES = ["today", "teal", "purple", "green", "red"] as const;
export const DOC_FONT_CHOICES = ["normal", "large"] as const;

/** A444: draft translations of the document headings (Settings > Wording keys). On the customer's link only once Abraham
 * approves that language on Settings, New Plan Words (docLanguageSpanishApproved, docLanguageFrenchApproved; Off to start). */
export const languageApproved = (st: St, l: "spanish" | "french") => st?.[l === "spanish" ? "docLanguageSpanishApproved" : "docLanguageFrenchApproved"] === true;
export const DOC_LANGUAGE_CHOICES = ["english", "spanish", "french"] as const;
export const DOC_LANGUAGE_DRAFT: Record<"spanish" | "french", Record<string, string>> = {
  spanish: {
    "invoice.titleInvoice": "Factura",
    "invoice.titleQuote": "Cotización",
    "invoice.titleCredit": "Nota de crédito",
    "invoice.billTo": "Facturar a",
    "invoice.itemsHeading": "Artículos",
    "invoice.colDescription": "Artículo",
    "invoice.colQty": "Cantidad",
    "invoice.colPrice": "Precio",
    "invoice.colAmount": "Importe",
    "invoice.subtotal": "Subtotal",
    "invoice.total": "Total",
    "invoice.balanceDue": "Saldo pendiente",
  },
  french: {
    "invoice.titleInvoice": "Facture",
    "invoice.titleQuote": "Devis",
    "invoice.titleCredit": "Avoir",
    "invoice.billTo": "Facturer à",
    "invoice.itemsHeading": "Articles",
    "invoice.colDescription": "Article",
    "invoice.colQty": "Quantité",
    "invoice.colPrice": "Prix",
    "invoice.colAmount": "Montant",
    "invoice.subtotal": "Sous-total",
    "invoice.total": "Total",
    "invoice.balanceDue": "Solde dû",
  },
};

export type DocView = {
  hidePriceQty?: boolean;
  hideLineDetail?: boolean;
  /** line id -> photo address (A418, quotes only) */
  photos?: Record<number, string>;
  /** line id -> "Name: value" lines (A442) */
  lineDetails?: Record<number, string[]>;
  event?: { label: string; value: string }[];
  sender?: { label: string; value: string };
  accent?: string;
  large?: boolean;
  /** Settings > Wording key -> the chosen language's draft word (A444) */
  lang?: Record<string, string>;
};

/** The names typed one a line in docPrintDetails (A442). */
export const printDetailNames = (st: St) => String(st?.docPrintDetails ?? "").split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 10);

/** A444: the draft headings for the chosen language, or none (English = today; the customer's link waits for approval). */
export function languageWords(st: St, customer: boolean): Record<string, string> | undefined {
  const l = String(st?.docLanguage ?? "english");
  if (l !== "spanish" && l !== "french") return undefined;
  if (customer && !languageApproved(st, l)) return undefined;
  return DOC_LANGUAGE_DRAFT[l];
}

type DocLike = { doc: { kind: string; orderId: number | null; createdBy: number | null }; lines: { id: number; productId: number | null }[] };

/** Everything the switches add for one document. Every switch Off = {} (the document exactly as today). */
export async function docViewFor(d: DocLike, st: St, customer: boolean): Promise<DocView> {
  const v: DocView = {};
  if (on(st, "docHidePriceQtyOn")) v.hidePriceQty = true;
  if (on(st, "docHideLineDetailOn")) v.hideLineDetail = true;
  const accent = DOC_ACCENTS[String(st?.docAccentColor ?? "today")];
  if (accent) v.accent = accent;
  if (st?.docFontSize === "large") v.large = true;
  const lang = languageWords(st, customer);
  if (lang) v.lang = lang;

  const names = printDetailNames(st);
  const photos = on(st, "docItemPhotosOn") && d.doc.kind === "quote";
  const productIds = [...new Set(d.lines.map((l) => l.productId).filter((p): p is number => Number.isInteger(p)))];
  if ((photos || names.length) && productIds.length) {
    const ps = await db.select({ id: schema.products.id, imageUrl: schema.products.imageUrl, details: schema.products.details }).from(schema.products).where(inArray(schema.products.id, productIds));
    const byId = new Map(ps.map((p) => [p.id, p]));
    if (photos) {
      v.photos = {};
      for (const l of d.lines) {
        const url = l.productId ? byId.get(l.productId)?.imageUrl : null;
        if (url && /^(https:\/\/|\/)[^\s"'<>]+$/.test(url)) v.photos[l.id] = url;
      }
    }
    if (names.length) {
      v.lineDetails = {};
      for (const l of d.lines) {
        const det = (l.productId ? byId.get(l.productId)?.details : null) ?? {};
        const rows = names.filter((n) => String(det[n] ?? "").trim()).map((n) => `${n}: ${String(det[n]).trim()}`);
        if (rows.length) v.lineDetails[l.id] = rows;
      }
    }
  }

  // Admin deep audit (Dec 4, 2026): the event and sender labels show only in Abraham's approved words (Settings, New Plan Words)
  const dw = (await import("@/lib/draft-words")).approvedWords("docView", st as Record<string, unknown>);
  if (dw && on(st, "docShowEventOn") && d.doc.orderId) {
    const [o] = await db.select({ e: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, d.doc.orderId)).limit(1);
    const e = (o?.e ?? {}) as Record<string, string>;
    const rows = [
      ...(e.guests ? [{ label: dw.guests, value: String(e.guests) }] : []),
      ...(e.eventType ? [{ label: dw.eventType, value: String(e.eventType) }] : []),
    ];
    if (rows.length) v.event = rows;
  }

  if (dw && on(st, "docShowSenderOn")) {
    let who: number | null = null;
    if (d.doc.orderId && st?.salesRepsOn === true) who = await (await import("@/lib/sales-reps")).repOf(d.doc.orderId);
    who ??= d.doc.createdBy;
    if (who) {
      const [u] = await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, who)).limit(1);
      if (u?.name) v.sender = { label: dw.sender, value: u.name };
    }
  }
  return v;
}
