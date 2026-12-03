import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/order-number";
import { CANCELLED_BADGE_DRAFT, CANCELLED_CREDIT_NOTE_DRAFT, CANCELLED_REFUND_DUE_DRAFT, CANCELLED_VOID_BADGE_DRAFT, type DocKind, type docDetail } from "@/lib/invoices";
import { titleCase } from "@/lib/title-case";
import { word as ownerWord } from "@/lib/customer-words";
import { DOC_TRANSLATIONS, TODAY_VIEW, fill } from "@/lib/books-documents";
import type { DocView as AdminDocView } from "@/lib/doc-view";

/** The title by kind, in the Owner's words (Settings > Wording, Nov 28, 2026). */
const TITLE: Record<DocKind, string> = { invoice: "invoice.titleInvoice", quote: "invoice.titleQuote", credit_note: "invoice.titleCredit" };

const m = (c: number) => (c < 0 ? `-${formatMoney(-c)}` : formatMoney(c));
/** D7 lines ("Paid: $232.47", "Total due: $0.00"): always dollars and cents, as Abraham wrote them. */
const mc = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** D7: one line per payment on the invoice (oldest first), a refund as a minus; the same entries that make "paid". */
export function invoicePaidLines(d: { payments?: { id: number; kind: string; amountCents: number }[] }) {
  return (d.payments ?? []).filter((p) => p.amountCents !== 0).map((p) => ({ key: p.id, cents: p.kind === "refund" ? -p.amountCents : p.amountCents })); // as docDetail's paidCents
}

/** The printed invoice, quote or credit note: the same in Admin and on the customer's own page. Every fixed word comes
 * from Settings > Wording (call loadWords() on the page first so the newest words show). */
/** `h1`: the customer's own invoice page uses the title as its one H1 (deep check 0600; Admin pages have their own). */
/** The delivery line(s): shown in the totals, not with the items (Abraham, Nov 29, 2026: "Delivery stays inside the totals"). */
export function isDeliveryLine(l: { lineKind?: string | null; description: string }) {
  return l.lineKind === "delivery" || (!l.lineKind && l.description.trim() === ownerWord("receipt.delivery"));
}

/**
 * Invoice design (Abraham, Nov 29, 2026, 12:23-12:56 AM ET, final): the header with "Hup Up Attractions Inc.", the tagline
 * and the phone, website and email on the left, the logo top right; under it the title with a Paid (green) or Unpaid
 * (red) badge from the real balance, the order number then the date on the right; the items as "Category - Item" with
 * their date under the name; the totals "Rentals subtotal", Delivery, Subtotal, Sales tax, Total, each payment, Total
 * due. No terms line. Every word from Settings > Wording.
 */
/**
 * Payments decisions Y49 and Y50 alternatives (both as today unless changed in Admin): `badge` false leaves out the Paid or
 * Unpaid badge; `creditNoteWords` (empty = today) adds one line for the amount paid over the new total, as a minus.
 */
/**
 * Two sets of view options, each Off = today: Books Options (d.docView, src/lib/books-documents.ts, A435-A444 on Books
 * documents) and the Admin document view options (d.view, src/lib/doc-view.ts): photos on quotes (A418), no Quantity and
 * Price columns (A435), no small line under items (A436), guest count and event type (A439), the sender (A440), item
 * details (A442), a fixed accent color and larger print (A443), draft headings in another language (A444).
 */
export default function InvoiceDocument({ d, h1 = false, ...opts }: { d: Omit<NonNullable<Awaited<ReturnType<typeof docDetail>>>, "docView"> & { docView?: import("@/lib/books-documents").DocView } & { view?: { badge?: boolean; creditNoteWords?: string } & AdminDocView }; h1?: boolean; badge?: boolean; creditNoteWords?: string }) {
  // the pages put the Admin options on d.view (invoiceViewOptions); nothing there = today
  const badge = opts.badge ?? d.view?.badge ?? true;
  const creditNoteWords = opts.creditNoteWords ?? d.view?.creditNoteWords ?? "";
  const { doc } = d;
  // New plan A435-A444 (Books Options, today's look while they are empty)
  const v = d.docView ?? TODAY_VIEW;
  const av: AdminDocView = d.view ?? {};
  // A444 (Admin): the chosen language's draft heading first; then the Books Options language; else the Owner's words
  const word = (key: string, vars: Record<string, string | number> = {}) => av.lang?.[key] ?? (v.lang && DOC_TRANSLATIONS[v.lang][key] ? fill(DOC_TRANSLATIONS[v.lang][key], Object.fromEntries(Object.entries(vars).map(([k, x]) => [k, String(x)]))) : ownerWord(key, vars));
  const pq = !v.hidePriceQty && !av.hidePriceQty;
  const accent = av.accent ? { borderColor: av.accent } : undefined;
  const title = word(TITLE[doc.kind as DocKind] ?? "invoice.titleInvoice");
  const items = d.lines.filter((l) => !isDeliveryLine(l));
  const deliveries = d.lines.filter((l) => isDeliveryLine(l));
  const rentals = items.reduce((n, l) => n + l.lineCents, 0);
  const paid = doc.kind === "invoice" && d.balanceCents <= 0;
  const fromBooking = Boolean(doc.orderId); // made from a booking: its address is the order's delivery address
  return (
    <article className="card bg-white p-8 print:p-0 print:shadow-none" data-invoice {...(av.large ? { "data-doc-large": "" } : {})}>
      {/* A443: fixed sizes only (never typed by staff) */}
      {av.large && <style>{"[data-doc-large] .text-sm{font-size:1rem;line-height:1.6rem}[data-doc-large] .text-xs{font-size:.875rem;line-height:1.35rem}"}</style>}
      <header className="mb-5 flex items-start justify-between gap-4 border-b border-line pb-5" data-invoice-header>
        <div className="text-sm leading-6">
          <div className="text-2xl font-black" data-invoice-business>{word("invoice.businessName")}</div>
          <div className="italic" data-invoice-tagline>{word("invoice.tagline")}</div>
          {d.extras?.street && <div data-invoice-street>{d.extras.street}</div>}
          <div className="mt-1">{word("invoice.phone")}</div>
          <div>{word("invoice.website")}</div>
          <div>{word("invoice.email")}</div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hupup-logo-h96@1x.png" srcSet="/brand/hupup-logo-h96@1x.png 1x, /brand/hupup-logo-h96@2x.png 2x" width={91} height={96} alt="Hup Up Attractions" className="h-20 w-auto" data-invoice-logo />
      </header>
      <section className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            {h1 ? <h1 className="text-2xl font-black tracking-wide" style={av.accent ? { color: av.accent } : undefined}>{titleCase(title)}</h1> : <div className="text-2xl font-black tracking-wide" style={av.accent ? { color: av.accent } : undefined}>{titleCase(title)}</div>}
            {doc.kind === "invoice" && d.cancelled ? (
              // a cancelled booking (draft, shown only once Abraham approves; Books audit Dec 2, 2026)
              <span className="rounded bg-[#6B7280] px-2 py-0.5 text-sm font-black text-white" data-invoice-badge={d.cancelledMode === "voidCredit" ? "void" : "cancelled"}>{d.cancelledMode === "voidCredit" ? CANCELLED_VOID_BADGE_DRAFT : CANCELLED_BADGE_DRAFT}</span>
            ) : doc.kind === "invoice" ? (!badge ? null :
              <span className={`rounded px-2 py-0.5 text-sm font-black text-white ${paid ? "bg-[#13895C]" : "bg-[#C83A2F]"}`} data-invoice-badge={paid ? "paid" : "unpaid"}>{word(paid ? "invoice.badgePaid" : "invoice.badgeUnpaid")}</span>
            ) : (
              <span className="rounded-full bg-bg px-3 py-0.5 text-xs font-bold" data-invoice-status>{d.status}</span>
            )}
          </div>
          <div className="text-sm text-muted">{doc.number ?? `#${doc.id}`}</div>
        </div>
        <div className="text-right text-sm leading-6">
          {doc.orderId && <div className="font-bold" data-order-number>{word("invoice.order", { order: orderNumber(doc.orderId) })}</div>}
          <div>{word("invoice.date", { date: doc.issueDate })}</div>
          {doc.kind === "invoice" && <div>{word("invoice.due", { date: doc.dueDate })}</div>}
          {av.event?.map((r) => <div key={r.label} data-doc-event>{r.label}: {r.value}</div>)}
          {av.sender && <div data-doc-sender>{av.sender.label}: {av.sender.value}</div>}
        </div>
      </section>
      <section className="mb-6 text-sm leading-6">
        <div className="text-xs font-bold tracking-wider text-muted">{titleCase(word("invoice.billTo"))}</div>
        <div className="font-bold">{doc.customerName}</div>
        {doc.billingAddress && !fromBooking && <div>{doc.billingAddress}</div>}
        {doc.customerEmail && <div>{doc.customerEmail}</div>}
        {doc.customerPhone && <div>{doc.customerPhone}</div>}
        {doc.taxExempt && <div className="mt-1 font-semibold">{word("invoice.taxExempt")}{doc.exemptCertNo ? `, certificate ${doc.exemptCertNo}` : ""}</div>}
      </section>
      {(v.topLines.length > 0 || v.customLines.length > 0) && (
        <section className="mb-6 text-sm leading-6" data-invoice-doc-lines>
          {v.topLines.map((t) => <div key={t} data-invoice-top-line>{t}</div>)}
          {v.customLines.map((c, i) => <div key={`${c.label}-${i}`} data-invoice-custom-field>{c.label}: {c.value}</div>)}
        </section>
      )}
      {/* Q52 (Abraham, Dec 1, 2026, 10:44 PM ET): on a document made from a booking the address is the delivery address,
          under its own heading "Delivery Address" (editable in Admin), so it no longer runs into the items */}
      {doc.billingAddress && fromBooking && (
        <section className="mb-6 text-sm leading-6" data-invoice-delivery-address>
          <div className="text-xs font-bold tracking-wider text-muted">{word("invoice.deliveryAddressHeading")}</div>
          <div>{doc.billingAddress}</div>
        </section>
      )}
      <div className="text-xs font-bold tracking-wider text-muted" data-invoice-items-heading>{word("invoice.itemsHeading")}</div>
      <table className="mb-6 w-full text-sm">
        <thead><tr className="border-b-2 border-navy text-left" style={accent}><th className="py-2">{word("invoice.colDescription")}</th>{pq && <th className="py-2 text-right">{word("invoice.colQty")}</th>}{pq && <th className="py-2 text-right">{word("invoice.colPrice")}</th>}<th className="py-2 text-right">{word("invoice.colAmount")}</th></tr></thead>
        <tbody>
          {d.lines.length ? items.map((l) => (
            <tr key={l.id} className="border-b border-line" data-invoice-line={l.lineKind ?? "line"}>
              <td className="py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {av.photos?.[l.id] ? <img src={av.photos[l.id]} alt={l.description} width={64} height={64} className="mb-1 h-16 w-16 rounded object-cover" data-doc-photo /> : l.productId && v.photos?.[l.productId] && <img src={v.photos[l.productId]} alt={l.description} width={64} height={64} className="mb-1 h-16 w-16 rounded object-cover" data-invoice-line-photo />}
                <div>{l.description}</div>
                {l.detail && !v.hideDetails && !av.hideLineDetail && <div className="text-xs text-muted" data-invoice-line-detail>{l.detail}</div>}
                {av.lineDetails?.[l.id]?.map((t) => <div key={t} className="text-xs text-muted" data-doc-item-detail>{t}</div>)}
              </td>
              {pq && <td className="py-2 text-right align-top">{l.qty}</td>}{pq && <td className="py-2 text-right align-top">{m(l.unitCents)}</td>}<td className="py-2 text-right align-top">{m(l.lineCents)}</td>
            </tr>
          )) : (
            <tr className="border-b border-line"><td className="py-2">{doc.notes || word("invoice.rentalServices")}</td>{pq && <td className="py-2 text-right">1</td>}{pq && <td className="py-2 text-right">{m(doc.amountCents)}</td>}<td className="py-2 text-right">{m(doc.amountCents)}</td></tr>
          )}
        </tbody>
      </table>
      <div className="ml-auto max-w-xs space-y-1 text-sm" data-invoice-totals>
        {d.lines.length > 0 && <div className="flex justify-between" data-invoice-rentals-subtotal><span>{word("invoice.rentalsSubtotal")}</span><span>{m(rentals)}</span></div>}
        {deliveries.map((l) => <div key={l.id} className="flex justify-between" data-invoice-delivery><span>{l.description}</span><span>{m(l.lineCents)}</span></div>)}
        {doc.subtotalCents !== null && <div className="flex justify-between"><span>{word("invoice.subtotal")}</span><span>{m(doc.subtotalCents)}</span></div>}
        {doc.discountCents > 0 && <div className="flex justify-between"><span>{word("invoice.discount")}</span><span>-{m(doc.discountCents)}</span></div>}
        {doc.subtotalCents !== null && <div className="flex justify-between"><span>{word("invoice.salesTax")}</span><span>{m(doc.taxCents)}</span></div>}
        <div className="flex justify-between border-t-2 border-navy pt-1 text-base font-black" style={accent}><span>{word("invoice.total")}</span><span>{m(doc.amountCents)}</span></div>
        {doc.kind === "invoice" && (
          <>
            {doc.depositRequiredCents > 0 && <div className="flex justify-between"><span>{word("invoice.deposit")}</span><span>{m(doc.depositRequiredCents)}</span></div>}
            {/* Abraham, Nov 29, 2026, 3:00 PM (decision D7): each payment the customer made is its own line "Paid: {amount}",
                then one "Total due: {amount}" (the balance left; $0.00 when nothing is left). A refund shows as a minus. */}
            {invoicePaidLines(d).map((p) => (
              <div key={p.key} className="flex justify-between" data-invoice-paid><span>{word("invoice.paid")}:</span><span>{mc(p.cents)}</span></div>
            ))}
            {d.creditCents > 0 && <div className="flex justify-between"><span>{word("invoice.credits")}</span><span>-{m(d.creditCents)}</span></div>}
            {creditNoteWords && d.balanceCents < 0 && <div className="flex justify-between" data-invoice-credit-note-line><span>{creditNoteWords}:</span><span>{mc(d.balanceCents)}</span></div>}
            {d.creditNoteCents > 0 && <div className="flex justify-between" data-invoice-cancel-credit><span>{CANCELLED_CREDIT_NOTE_DRAFT}</span><span>-{m(d.creditNoteCents)}</span></div>}
            {d.refundDueCents > 0 && <div className="flex justify-between font-bold" data-invoice-refund-due><span>{CANCELLED_REFUND_DUE_DRAFT}:</span><span>{m(d.refundDueCents)}</span></div>}
            <div className="flex justify-between text-base font-black" data-invoice-total-due><span>{word("invoice.balanceDue")}:</span><span>{mc(Math.max(0, d.balanceCents))}</span></div>
          </>
        )}
      </div>
      {doc.notes && d.lines.length > 0 && <p className="mt-6 text-sm">{doc.notes}</p>}
      {d.extras?.terms && <p className="mt-6 text-xs text-muted" data-invoice-terms-line>{d.extras.terms}</p>}
      {d.extras?.footer && <p className="mt-4 border-t border-line pt-3 text-center text-xs text-muted" data-invoice-footer>{d.extras.footer}</p>}
    </article>
  );
}
