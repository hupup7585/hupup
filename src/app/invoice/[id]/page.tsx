import { firstParams } from "@/lib/filter-params";
import { notFound } from "next/navigation";
import { docDetail } from "@/lib/invoices";
import { invoiceLinkState, verifyInvoiceLink } from "@/lib/signed-link";
import InvoiceDocument from "@/components/InvoiceDocument";
import PrintButton from "@/app/admin/(app)/bookkeeping/print/PrintButton";

export const dynamic = "force-dynamic";
/** WB-43 / WB-44: the title style and description from Admin (defaults = today's); the number only on a real link. */
export async function generateMetadata({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = Number((await params).id);
  const { t, v, e } = firstParams(await searchParams);
  let invoiceNumber: string | null = null;
  try {
    if (verifyInvoiceLink(id, t, v, e)) {
      const { invoiceLinkVersion } = await import("@/lib/invoice-link");
      if (invoiceLinkState(id, { t, v, e }, await invoiceLinkVersion(id)) === "ok") invoiceNumber = (await docDetail(id))?.doc.number ?? null;
    }
  } catch {
    invoiceNumber = null;
  }
  return (await import("@/lib/page-meta")).pageMeta("invoice", { invoiceNumber });
} // S42: no description inherited from the home page (noindex)

/** The customer's own invoice (Abraham, Nov 15, 2026): opened from the signed link we send; view and print only. */
export default async function CustomerInvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = Number((await params).id);
  const { t, v, e, a, p } = firstParams(await searchParams); // T23: a value given twice
  // Deep check W-04: an older link (after "Make a New Customer Link") or a wrong one: not found, as before
  if (!verifyInvoiceLink(id, t, v, e)) notFound();
  const { expiredInvoiceWords, invoiceLinkVersion } = await import("@/lib/invoice-link");
  const state = invoiceLinkState(id, { t, v, e }, await invoiceLinkVersion(id));
  if (state === "bad") notFound();
  if (state === "expired") {
    const words = await expiredInvoiceWords(); // Off until Abraham approves the words: the not-found page, as today
    if (!words) notFound();
    return (
      <main className="min-h-screen bg-bg px-4 py-8" data-invoice-expired>
        <div className="mx-auto max-w-md rounded-2xl bg-white p-6 text-center">
          <h1 className="text-xl font-bold">{words}</h1>
        </div>
      </main>
    );
  }
  const d = await docDetail(id);
  await (await import("@/lib/customer-words")).loadWords(); // the Owner's words (Settings > Wording)
  if (!d || d.doc.status === "draft" || d.doc.status === "void") notFound();
  Object.assign(d, { view: await (await import("@/lib/money-alternatives")).invoiceViewOptions({ d, customer: true }) }); // Y49, Y50 (today unless changed)
  await (await import("@/lib/invoice-tracking")).recordView(id); // Books Spec P2-14: Off until switched on; never throws
  // Ideas list Website #20 (siteInvoicePdfOn, Off): a Download as PDF button
  const pdfLabel = (await import("@/lib/web-ideas-2")).invoicePdfLabel((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  return (
    <main className="min-h-screen bg-bg px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 flex justify-end print:hidden">
          <PrintButton />
          {pdfLabel && <a className="btn-ghost ml-2" href={`/invoice/${id}/pdf?${new URLSearchParams(Object.entries({ t, v, e }).filter((x): x is [string, string] => Boolean(x[1]))).toString()}`} data-invoice-pdf>{pdfLabel}</a>}
        </div>
        <InvoiceDocument d={d} h1 />
        {d.doc.kind === "quote" && (await quoteAcceptBox(id, { t, v, e }, a))}
        {d.doc.kind === "quote" && (await eventPlanBox(id, { t, v, e }, p))}
      </div>
    </main>
  );
}

/** A413 (quoteAcceptOnlineOn, Off): the Accept box under a quote. Off, accepted elsewhere, or turned off for this quote: nothing. */
async function quoteAcceptBox(id: number, q: { t?: string; v?: string; e?: string }, a?: string) {
  const L = await import("@/lib/quote-accept");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const can = await L.canAcceptOnline(id, st);
  if (can === "no") return null;
  const W = (await import("@/lib/draft-words")).approvedWords("quoteAccept", st); // only approved words (canAcceptOnline checks too)
  if (!W) return null;
  const { acceptQuoteOnlineAction } = await import("./actions");
  return (
    <section className="mt-4 rounded-2xl bg-white p-6 print:hidden" data-quote-accept>
      <h2 className="text-lg font-bold">{W.heading}</h2>
      {can === "accepted" || a === "1" ? (
        <p role="status">{W.done}</p>
      ) : (
        <form action={acceptQuoteOnlineAction} className="mt-2 flex flex-wrap items-end gap-2">
          <p className="w-full text-sm">{W.body}</p>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="t" value={q.t ?? ""} />
          <input type="hidden" name="v" value={q.v ?? "0"} />
          <input type="hidden" name="e" value={q.e ?? "0"} />
          <label className="block grow"><span className="label">Full Name</span><input name="name" maxLength={120} required className="input" autoComplete="name" /></label>
          <button className="btn" type="submit">{W.button}</button>
        </form>
      )}
    </section>
  );
}

/** A430 (eventPlanFormOn, Off): the customer's event details form under a quote, in the approved words only. Saved for staff only. */
async function eventPlanBox(id: number, q: { t?: string; v?: string; e?: string }, p?: string) {
  const X = await import("@/lib/quote-extras");
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!(await X.eventPlanOpen(id, st))) return null;
  const W = (await import("@/lib/draft-words")).approvedWords("eventPlan", st); // only approved words (eventPlanOpen checks too)
  if (!W) return null;
  const { EVENT_LABEL } = await import("@/lib/event-details");
  const { saveEventPlanAction } = await import("./actions");
  return (
    <section className="mt-4 rounded-2xl bg-white p-6 print:hidden" data-event-plan>
      <h2 className="text-lg font-bold">{W.heading}</h2>
      {p === "1" ? (
        <p role="status">{W.done}</p>
      ) : (
        <form action={saveEventPlanAction} className="mt-2 grid gap-2 sm:grid-cols-2">
          <p className="text-sm sm:col-span-2">{W.body}</p>
          {p === "0" && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{W.error}</p>}
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="t" value={q.t ?? ""} />
          <input type="hidden" name="v" value={q.v ?? "0"} />
          <input type="hidden" name="e" value={q.e ?? "0"} />
          {X.EVENT_PLAN_FIELDS.map((f) => (
            <label key={f} className="block"><span className="label">{EVENT_LABEL[f]}</span><input name={f} maxLength={120} className="input" inputMode={f === "guests" ? "numeric" : f === "contactPhone" ? "tel" : undefined} /></label>
          ))}
          <div className="sm:col-span-2"><button className="btn" type="submit">{W.button}</button></div>
        </form>
      )}
    </section>
  );
}
