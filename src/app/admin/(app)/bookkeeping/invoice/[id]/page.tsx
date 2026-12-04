import { isDbId } from "@/lib/db-id";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { notFound } from "next/navigation";
import { canUseBooks, invoiceSender, requireBooks } from "@/lib/books";
import { docDetail } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";
import PrintButton from "../../print/PrintButton";
import { DocFieldsForm } from "../../new-plan-cards";
import InvoiceDocument from "@/components/InvoiceDocument";
import CopyLink from "@/components/CopyLink";
import { currentInvoiceLink } from "@/lib/invoice-link";
import { INVOICE_EMAIL_DRAFT, invoiceEmailOn } from "@/lib/invoice-share";
import * as I from "../../invoice-actions";
import * as A from "../../actions";

export const dynamic = "force-dynamic";

const m = (c: number) => (c < 0 ? `-${formatMoney(-c)}` : formatMoney(c));

/** A branded invoice, quote or credit note (Bookkeeping spec 3.1). Print, or save as PDF from the browser. */
export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  const staff = (await invoiceSender()) ?? (await requireBooks()); // Books, or a Secretary while Y48's switch is on (Off = Books only, today)
  const books = await canUseBooks(staff); // the Books-only buttons (Set Status, Void) stay for Books
  const docId = Number((await params).id);
  const d = isDbId(docId) ? await docDetail(docId) : null; // S36
  await (await import("@/lib/customer-words")).loadWords(); // the Owner's words (Settings > Wording)
  if (!d) notFound();
  Object.assign(d, { view: await (await import("@/lib/money-alternatives")).invoiceViewOptions({ d, customer: false }) }); // Y49, Y50 (today unless changed)
  const sp = await searchParams;
  const { doc } = d;
  return (
    <div className="mx-auto max-w-4xl">
      {sp.msg && <p className="no-print mb-4 rounded-xl bg-[#E3F8EF] px-4 py-3 text-sm font-semibold text-[#13895C]" role="status">{sp.msg}</p>}
      {sp.err && <p className="no-print mb-4 rounded-xl bg-[#FFE6E4] px-4 py-3 text-sm font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}
      <div className="no-print mb-4 flex flex-wrap items-center gap-2" data-invoice-actions>
        <a href="/admin/bookkeeping?tab=invoices" className="btn-ghost">← Invoices</a>
        <PrintButton />
        {doc.status !== "draft" && doc.status !== "void" && (
          <span className="flex flex-wrap items-center gap-2" data-invoice-share>
            <CopyLink url={await currentInvoiceLink(doc.id)} label="Copy Customer Link" />
            {/* Deep check W-04: take back a link sent by mistake or forwarded */}
            <form action={I.newInvoiceLinkAction}>
              <input type="hidden" name="id" value={doc.id} />
              <ConfirmSubmit message="Make a new customer link? Every link sent before for this invoice stops working." className="btn-ghost">Make a New Customer Link</ConfirmSubmit>
            </form>
            {doc.customerEmail && (
              <form action={I.emailDocAction}>
                <input type="hidden" name="id" value={doc.id} />
                <button className="btn-ghost">Email to Customer</button>
              </form>
            )}
          </span>
        )}
        {doc.kind === "invoice" && doc.status === "open" && (await lateFeeDue(doc)) && (
          <form action={I.addLateFeeAction} data-late-fee><input type="hidden" name="id" value={doc.id} /><button className="btn-secondary">Add Late Fee</button></form>
        )}
        {doc.status === "draft" && <form action={I.issueDocAction}><input type="hidden" name="id" value={doc.id} /><button className="btn-dark">Issue</button></form>}
        {doc.kind === "quote" && (await import("@/lib/quote-tools")).quoteToolsOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>) && <a className="btn-ghost" href={`/admin/quote-tools?id=${doc.id}`} data-quote-tools-link>Quote Tools</a>}
        {doc.kind === "quote" && doc.status === "open" && !doc.relatedInvoiceId && <form action={I.quoteToInvoiceAction}><input type="hidden" name="id" value={doc.id} /><button className="btn-dark">Turn Into an Invoice</button></form>}
        {books && doc.kind === "invoice" && doc.status === "open" && (
          <form action={I.manualStatusAction} className="flex flex-wrap items-center gap-1">
            <input type="hidden" name="id" value={doc.id} />
            <select aria-label="Status" name="status" defaultValue={doc.manualStatus ?? ""} className="input w-36 py-1 text-sm"><option value="">Normal</option><option value="disputed">Disputed</option><option value="written_off">Written Off</option><option value="refunded">Refunded</option></select>
            <input name="reason" placeholder="Reason for the status" aria-label="Reason for the status" className="input w-48 py-1 text-sm" />
            <button className="text-sm font-bold text-navy">Set Status</button>
          </form>
        )}
        {books && doc.status !== "void" && (
          <form action={A.voidInvoiceAction} className="flex items-center gap-1"><input type="hidden" name="id" value={doc.id} /><input name="reason" placeholder="Reason to void" aria-label="Reason to void" className="input w-40 py-1 text-sm" /><ConfirmSubmit message="Void this invoice? It stays on record as voided." className="text-sm font-bold text-[#C83A2F]">Void</ConfirmSubmit></form>
        )}
      </div>

      <InvoiceDocument d={d} />
      <DocFieldsForm invoiceId={doc.id} />

      {!(await invoiceEmailOn()) && doc.customerEmail && doc.status !== "draft" && (
        <p className="no-print mt-3 text-xs text-muted" data-invoice-email-draft>
          Email to customer is turned off (Bookkeeping, Settings, Refunds and invoice emails). The approved wording: Subject: &ldquo;{INVOICE_EMAIL_DRAFT.subject("INV-1001")}&rdquo;. Message: &ldquo;{INVOICE_EMAIL_DRAFT.body("INV-1001", "(link)")}&rdquo;
        </p>
      )}
      {doc.kind === "invoice" && doc.status === "open" && (await Milestones({ id: doc.id, inCents: d.paidCents + d.creditCents, totalCents: doc.amountCents }))}
      {doc.kind === "invoice" && d.payments.length > 0 && (
        <section className="no-print card mt-5 p-5">
          <h2 className="mb-2 text-lg font-bold">Payments</h2>
          <ul className="text-sm">{d.payments.map((p) => <li key={p.id}>{p.entryDate} · {p.kind === "refund" ? "Refund" : "Payment"} {m(p.amountCents)} {p.method ?? ""}{p.checkNo ? ` #${p.checkNo}` : ""}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

/** Books Spec P2-12: the invoice's payment milestones (Admin only), behind Books Options "Payment Milestones". */
async function Milestones({ id, inCents, totalCents }: { id: number; inCents: number; totalCents: number }) {
  const M = await import("@/lib/books-milestones");
  if (!(await M.milestonesOn())) return null;
  const list = (await M.milestonesFor(id)) ?? [];
  const { todayISO } = await import("@/lib/dates");
  const states = M.milestoneStates(list, inCents, todayISO());
  const word = { paid: "Paid", part: "Part paid", due: "Due", late: "Late" } as const;
  return (
    <section className="no-print card mt-5 p-5" data-milestones>
      <h2 className="mb-2 text-lg font-bold">Payment Milestones</h2>
      {M.scheduleGap(list, totalCents) !== 0 && (
        <p className="mb-2 text-sm font-semibold text-[#C83A2F]" role="alert" data-milestones-gap>
          The milestones add up to {m(totalCents - M.scheduleGap(list, totalCents))}; the invoice is now {m(totalCents)} (for example after a late fee). Save them again so they add up.
        </p>
      )}
      {states.length > 0 && (
        <ul className="mb-3 text-sm">
          {states.map((x, i) => (
            <li key={i}>{x.due} · {x.label || `Milestone ${i + 1}`} · {m(x.cents)} · {word[x.state]}{x.state === "part" || x.state === "late" ? ` (${m(x.filledCents)} paid)` : ""}</li>
          ))}
        </ul>
      )}
      <form action={I.saveMilestonesAction} className="space-y-2">
        <input type="hidden" name="id" value={id} />
        <label className="block text-sm font-semibold" htmlFor="milestones">One per Line: Date, Amount, Name</label>
        <textarea id="milestones" name="milestones" rows={3} className="input w-full text-sm" placeholder={"2027-05-01, 150.00, Deposit\n2027-06-10, rest, Balance"} defaultValue={list.map((x) => `${x.due}, ${(x.cents / 100).toFixed(2)}${x.label ? `, ${x.label}` : ""}`).join("\n")} />
        <p className="text-xs text-muted">The amounts add up to the invoice total (write &ldquo;rest&rdquo; for what is left). Shown in Admin only; the customer&rsquo;s invoice is unchanged. Empty clears the schedule.</p>
        <button className="btn-secondary">Save Milestones</button>
      </form>
    </section>
  );
}

/** Books deep check B-27: the Add Late Fee button shows when late fees are set and the invoice is past due by their days. */
async function lateFeeDue(doc: { dueDate: string | null }): Promise<boolean> {
  const { booksOptionNow } = await import("@/lib/books-options");
  const { parseLateFee } = await import("@/lib/invoices");
  const rule = parseLateFee(await booksOptionNow("booksLateFee"));
  const { addDays, todayISO } = await import("@/lib/dates");
  return Boolean(rule && doc.dueDate && addDays(doc.dueDate, rule.days) <= todayISO());
}
