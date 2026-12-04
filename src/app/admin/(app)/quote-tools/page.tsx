import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { invoiceSender, requireBooks } from "@/lib/books";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { dualDate, dualDateTime } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { quoteChooseAction, quoteEventAction, quoteGroupAction, quoteMoveAction, quoteOptionalAction, quotePlannerAction, quoteOnlineAcceptAction, quoteHoldInquiryAction, quoteEventPlanReviewedAction } from "./actions";

export const metadata = { title: "Quote Tools · Admin" };
export const dynamic = "force-dynamic";

/** New plan quotes (Dec 3, 2026): CR-B56 CR-B57 A302 A414 A421 A422 A423 A424 A428 A429. Not found while quoteToolsOn is Off. */
export default async function QuoteToolsPage({ searchParams }: { searchParams: Promise<{ id?: string; qm?: string; qms?: string }> }) {
  await ((await invoiceSender()) ?? requireBooks());
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const Q = await import("@/lib/quote-tools");
  if (!Q.quoteToolsOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.qm, sp.qms);
  const id = Number(sp.id ?? 0);
  const q = isDbId(id) ? await Q.quoteById(id) : null;
  if (sp.id && !q) notFound();
  if (!q) {
    const due = await Q.remindersDue(st);
    const X = await import("@/lib/quote-extras");
    // A425 (quoteExpiryListOn): every open quote with an end date still to come, soonest first
    const ends = X.quoteExpiryListOn(st) ? await X.upcomingExpirations(st, await (await import("@/lib/invoices")).quoteExpiryOn()) : null;
    return (
      <div className="w-full">
        <h1 className="mb-4 text-2xl font-black sm:text-3xl">Quote Tools</h1>
        {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
        <section className="card p-4 text-sm" data-quote-reminders>
          <h2 className="mb-2 text-lg font-extrabold">Quote Reminders Due ({due.length})</h2>
          <p className="mb-2 text-muted">Open quotes that end soon and have no reminder recorded yet. Nothing is sent from here: remind the customer yourself, then press Reminder Sent on the quote.</p>
          <ul>{due.map((d) => <li key={d.quote.id}><Link className="font-semibold text-navy underline" href={`/admin/quote-tools?id=${d.quote.id}`}>{d.quote.number ?? `Quote ${d.quote.id}`}</Link>, {d.quote.customerName}, ends {dualDate(d.expires)}</li>)}</ul>
          {!due.length && <p className="text-muted">None right now.</p>}
        </section>
        {ends && (
          <section className="card mt-4 p-4 text-sm" data-quote-end-dates>
            <h2 className="mb-2 text-lg font-extrabold">Upcoming Quote End Dates ({ends.length})</h2>
            <p className="mb-2 text-muted">Every open quote with an end date still to come, soonest first.</p>
            <ul>{ends.map((d) => <li key={d.quote.id}>{dualDate(d.expires)}: <Link className="font-semibold text-navy underline" href={`/admin/quote-tools?id=${d.quote.id}`}>{d.quote.number ?? `Quote ${d.quote.id}`}</Link>, {d.quote.customerName}, {formatMoney(d.quote.amountCents)}</li>)}</ul>
            {!ends.length && <p className="text-muted">No open quote has an end date still to come.</p>}
          </section>
        )}
      </div>
    );
  }
  const tl = await Q.timeline(q.id);
  const sends = tl.filter((r) => r.event === "sent").map((r) => r.at);
  const exp = Q.expiryOf(q.issueDate, sends, st);
  const lines = await db.select().from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, q.id)).orderBy(asc(schema.bookInvoiceLines.sortOrder), asc(schema.bookInvoiceLines.id));
  const optional = await Q.optionalOf(q.id);
  const tot = Q.totalsWithOptional(lines, optional);
  const groups = await Q.groupsFor(q.id);
  const planner = await Q.plannerOf(q.id);
  const A = await import("@/lib/quote-accept");
  const onlineOn = A.quoteAcceptOnlineOn(st);
  const noOnline = onlineOn ? await A.noOnlineAccept(q.id) : false;
  const draftLine = exp ? Q.expiryLineDraft(st, dualDate(exp)) : null;
  const X = await import("@/lib/quote-extras");
  const held = X.quoteHoldsInquiryOn(st) ? await X.inquiriesHeldBy(q.id) : null; // A427
  const plan = X.eventPlanFormOn(st) ? await X.eventPlanOf(q.id) : undefined; // A430
  const { EVENT_LABEL } = await import("@/lib/event-details");
  const hid = <input type="hidden" name="quoteId" value={q.id} />;
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <h1 className="text-2xl font-black sm:text-3xl">Quote Tools: {q.number ?? `Quote ${q.id}`}</h1>
      <p className="text-sm text-muted">{q.customerName} · <Link className="text-navy underline" href={`/admin/bookkeeping/invoice/${q.id}`}>Open the Quote</Link> · <Link className="text-navy underline" href="/admin/quote-tools">Quote Reminders Due</Link></p>
      {msg && <p className="card p-3 text-sm font-semibold" role="status">{msg}</p>}
      <section className="card p-4 text-sm" data-quote-timeline>
        <h2 className="mb-2 text-lg font-extrabold">What Happened</h2>
        <p className="mb-2">{exp ? <>Ends {dualDate(exp)} (counted from the {st.quoteExpiryFrom === "latest" ? "latest" : "first"} send).</> : "No end date (set the days in Settings)."}</p>
        {draftLine && <p className="mb-2 text-xs text-muted" data-quote-expiry-draft>Draft line for the quote email (not added to any email yet): &ldquo;{draftLine}&rdquo;</p>}
        <ul className="mb-3">{tl.map((r, i) => <li key={i}>{dualDateTime(r.at)}: <b>{Q.eventLabel(r.event)}</b>{r.note ? `, ${r.note}` : ""}</li>)}{!tl.length && <li className="text-muted">Nothing yet.</li>}</ul>
        <form action={quoteEventAction} className="flex flex-wrap items-end gap-2">
          {hid}
          <label className="block"><span className="label">What Happened</span><select name="event" className="input">{Q.QUOTE_EVENTS.filter(([k]) => k !== "converted").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="block grow"><span className="label">Note</span><input name="note" maxLength={300} className="input" /></label>
          <button className="btn-ghost" type="submit">Record</button>
        </form>
      </section>
      <section className="card p-4 text-sm" data-quote-lines>
        <h2 className="mb-2 text-lg font-extrabold">Lines</h2>
        <form action={quoteOptionalAction}>
          {hid}
          <table className="w-full">
            <thead><tr><th className="th">Optional</th><th className="th">Line</th><th className="th">Amount</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="td"><input type="checkbox" name="line" value={l.id} defaultChecked={optional.includes(l.id)} aria-label={`Optional: ${l.description}`} /></td>
                  <td className="td">{l.qty} × {l.description}</td>
                  <td className="td">{formatMoney(l.lineCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2">Total with optional lines {formatMoney(tot.withOptional)} · without them {formatMoney(tot.withoutOptional)}</p>
          <button className="btn-ghost mt-2" type="submit">Save Optional Lines</button>
        </form>
        {q.status === "draft" && (
          <div className="mt-3 flex flex-wrap gap-2" data-quote-move>
            {lines.map((l, i) => (
              <form key={l.id} action={quoteMoveAction} className="flex items-center gap-1">
                {hid}<input type="hidden" name="line" value={l.id} />
                <span className="text-xs">{l.description}</span>
                {i > 0 && <button name="dir" value="up" className="btn-ghost px-2 py-0.5 text-xs" type="submit" aria-label={`Move ${l.description} up`}>Up</button>}
                {i < lines.length - 1 && <button name="dir" value="down" className="btn-ghost px-2 py-0.5 text-xs" type="submit" aria-label={`Move ${l.description} down`}>Down</button>}
              </form>
            ))}
          </div>
        )}
      </section>
      <section className="card p-4 text-sm" data-quote-options>
        <h2 className="mb-2 text-lg font-extrabold">Options for This Customer</h2>
        {groups.map((g) => {
          const ids = g.data.quoteIds as number[];
          return (
            <form key={g.id} action={quoteChooseAction} className="mb-2 flex flex-wrap items-center gap-2">
              {hid}<input type="hidden" name="groupId" value={g.id} />
              <b>{String(g.data.label || "Options")}:</b>
              {ids.map((x, i) => <label key={x} className="flex items-center gap-1"><input type="radio" name="pick" value={x} defaultChecked={g.data.chosen === x} /> Option {Q.optionLetter(i)} (<Link className="text-navy underline" href={`/admin/quote-tools?id=${x}`}>{x === q.id ? "this quote" : `quote ${x}`}</Link>)</label>)}
              <button className="btn-ghost px-2 py-1 text-xs" type="submit">Customer Chose This</button>
            </form>
          );
        })}
        <form action={quoteGroupAction} className="flex flex-wrap items-end gap-2">
          {hid}
          <label className="block"><span className="label">Other Quote Numbers</span><input name="others" placeholder="Q-1002, Q-1003" className="input" /></label>
          <label className="block"><span className="label">Name</span><input name="label" maxLength={80} placeholder="Wedding options" className="input" /></label>
          <button className="btn-ghost" type="submit">Group as Options</button>
        </form>
      </section>
      <section className="card p-4 text-sm" data-quote-planner>
        <h2 className="mb-2 text-lg font-extrabold">Planner</h2>
        <p className="mb-2 text-muted">For a planner who reviews the quote for the customer. Nothing is sent from here: give it to the planner yourself and record it above.</p>
        <form action={quotePlannerAction} className="flex flex-wrap items-end gap-2">
          {hid}
          <label className="block"><span className="label">Planner Name</span><input name="name" defaultValue={planner?.name ?? ""} maxLength={80} className="input" /></label>
          <label className="block"><span className="label">Email or Phone</span><input name="contact" defaultValue={planner?.contact ?? ""} maxLength={120} className="input" /></label>
          <button className="btn-ghost" type="submit">Save Planner</button>
        </form>
      </section>
      {held && (
        <section className="card p-4 text-sm" data-quote-holds-inquiry>
          <h2 className="mb-2 text-lg font-extrabold">Website Inquiries This Quote Holds</h2>
          <ul className="mb-2">
            {held.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <Link className="text-navy underline" href={`/admin/inquiries?status=#inquiry-${i.id}`}>Inquiry {i.id}</Link>, {i.name}
                <form action={quoteHoldInquiryAction}>{hid}<input type="hidden" name="inquiryId" value={i.id} /><input type="hidden" name="hold" value="0" /><button className="btn-ghost px-2 py-0.5 text-xs" type="submit">Unlink</button></form>
              </li>
            ))}
            {!held.length && <li className="text-muted">None yet.</li>}
          </ul>
          <form action={quoteHoldInquiryAction} className="flex flex-wrap items-end gap-2">
            {hid}<input type="hidden" name="hold" value="1" />
            <label className="block"><span className="label">Inquiry Number</span><input name="inquiryId" inputMode="numeric" maxLength={9} required className="input" /></label>
            <button className="btn-ghost" type="submit">Link Inquiry</button>
          </form>
        </section>
      )}
      {plan !== undefined && (
        <section className="card p-4 text-sm" data-quote-event-plan>
          <h2 className="mb-2 text-lg font-extrabold">Event Details From the Customer</h2>
          {!plan ? <p className="text-muted">The customer has not sent event details from their link yet.</p> : (
            <>
              <p className="mb-2 text-muted">Sent {dualDateTime(plan.at)}. The order is not changed by this: copy what you want into the order yourself.{plan.reviewedAt ? ` Reviewed ${dualDateTime(plan.reviewedAt)}.` : ""}</p>
              <ul className="mb-2">{Object.entries(plan.details).map(([k, val]) => <li key={k}>{EVENT_LABEL[k as keyof typeof EVENT_LABEL] ?? k}: {val}</li>)}</ul>
              {!plan.reviewedAt && <form action={quoteEventPlanReviewedAction}>{hid}<button className="btn-ghost" type="submit">Mark as Reviewed</button></form>}
            </>
          )}
        </section>
      )}
      {onlineOn && (
        <section className="card p-4 text-sm" data-quote-online-accept>
          <h2 className="mb-2 text-lg font-extrabold">Accepting Online</h2>
          <p className="mb-2 text-muted">{noOnline ? "The customer cannot accept this quote from their link." : "The customer can accept this quote from their link. It shows on the timeline above."}</p>
          <form action={quoteOnlineAcceptAction}>
            {hid}
            <input type="hidden" name="off" value={noOnline ? "0" : "1"} />
            <button className="btn-ghost" type="submit">{noOnline ? "Allow Accepting Online" : "Turn off Accepting Online for This Quote"}</button>
          </form>
        </section>
      )}
    </div>
  );
}
