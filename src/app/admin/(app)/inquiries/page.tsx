import Link from "next/link";
import { eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { trustedMsg } from "@/lib/url-message";
import { PHOTO_LINK, photoKeysIn } from "@/lib/inquiry-photos";
import { INQUIRY_STATUSES, INQUIRY_STATUS_LABELS, type InquiryStatus } from "@/lib/inquiry-copy";
import { possibleCustomers, listInquiries, type HistoryLine } from "@/lib/inquiries";
import { addInquiryTaskAction, changeInquiryAction } from "./actions";

export const dynamic = "force-dynamic";

const fmt = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * New plan NP-W32 (Website-First 3.2 F and 4.3, Dec 3, 2026): Website Inquiries. Every form from the website's contact
 * and organizations forms, newest first. A lead only: nothing here books, holds or charges. Staff set the status,
 * assign it, add notes, and link it to a customer after checking it is the same person. Every change is kept.
 */
export default async function InquiriesPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const sp = await searchParams;
  const status = sp.status ?? "open";
  const rows = await listInquiries({ status, kind: sp.kind });
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  const staffName = (id: number | null) => (id ? (staff.find((x) => x.id === id)?.name ?? `Staff ${id}`) : "Nobody");
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const formsOn = s.siteInquiryFormOn === true || s.siteInquiryOrgFormOn === true;
  const filters: [string, string][] = [["open", "Open"], ["", "All"], ...INQUIRY_STATUSES.map((x): [string, string] => [x, INQUIRY_STATUS_LABELS[x]])];
  // A427 (quoteHoldsInquiryOn, Off = nothing shown): the quotes holding each inquiry
  const X = await import("@/lib/quote-extras");
  const heldBy = X.quoteHoldsInquiryOn(s) ? await X.quotesHoldingInquiries(rows.map((r) => r.id)) : null;
  // New plan A323 (leadFlagsOn, Off): an attention flag on each inquiry
  const OM = await import("@/lib/order-more");
  const flagsOn = OM.leadFlagsOn(s);
  const flagList = OM.parseFlags(s.leadFlagList);
  const inqFlags = flagsOn ? await OM.flagsFor("inquiry", rows.map((r) => r.id)) : new Map<number, import("@/lib/order-more").Flag>();
  const { setInquiryFlagAction } = await import("./flag-actions");
  const matches = await Promise.all(rows.map((r) => (r.customerId ? Promise.resolve([]) : possibleCustomers(r))));
  // new plan (switches, Off): the website funnel, lead scores and where each lead came from (staff only)
  const li = await import("@/lib/lead-insights");
  const funnel = li.funnelOn(s) ? await li.websiteFunnel(30) : null;
  const scoring = li.leadScoreOn(s);
  const today = (await import("@/lib/dates")).todayISO();
  // coverage A495/A496 (switch inquiryTasksOn, Off): follow-up tasks and appointments on an inquiry, in the Task Manager
  const it = await import("@/lib/inquiry-tasks");
  const tasksOn = it.inquiryTasksOn(s);
  const taskMap = tasksOn ? await it.tasksForInquiries(rows.map((r) => r.id)) : new Map();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Website Inquiries</h1>
      <p className="max-w-3xl text-sm text-gray-600">
        Questions sent from the website&apos;s contact and organizations forms. Each one is a lead only: nothing is booked, held or charged. Call the customer back, then make the order in New Booking.
        {!formsOn && " The forms are off now (Admin > All settings > Website: inquiry forms)."}
      </p>
      {ok && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{ok}</p>}
      {err && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{err}</p>}
      <nav aria-label="Filter" className="flex flex-wrap gap-2 text-sm">
        {filters.map(([v, label]) => (
          <Link key={v || "all"} href={`/admin/inquiries?status=${v}`} className={`rounded-full border px-3 py-1 ${status === v ? "bg-gray-900 text-white" : ""}`} data-inquiry-filter={v || "all"}>
            {label}
          </Link>
        ))}
      </nav>
      {funnel && (
        <section data-website-funnel className="rounded-lg border bg-white p-4 text-sm">
          <h2 className="font-semibold">Website Funnel, Last {funnel.days} Days</h2>
          <p className="mt-1">
            Page views: {funnel.views ?? "not counted (the visit counter is off)"}. Phone taps: {funnel.calls ?? "not counted"}. Text taps: {funnel.texts ?? "not counted"}.
            {" "}Inquiries: <strong>{funnel.inquiries}</strong>. Turned into orders: <strong>{funnel.converted}</strong>.
          </p>
          {funnel.bySource.length > 0 && (
            <p className="mt-1" data-funnel-sources>By source: {funnel.bySource.map(([k, n]) => `${k} ${n}`).join(", ")}.</p>
          )}
        </section>
      )}
      {rows.length === 0 && <p data-inquiries-empty className="text-gray-600">No inquiries here.</p>}
      <ul className="space-y-4">
        {rows.map((r, i) => (
          <li key={r.id} id={`inquiry-${r.id}`} data-inquiry={r.id} className="rounded-lg border bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {r.kind === "organization" ? `${r.orgName} (${r.name})` : r.name}
                <span className="ml-2 rounded bg-gray-100 px-2 py-0.5 text-xs font-normal">{r.kind === "organization" ? "Organization" : "Contact"}</span>
              </h2>
              <span className="text-sm text-gray-600">
                {inqFlags.get(r.id) && <span className="mr-2 rounded px-2 py-0.5 text-xs font-bold text-white" style={{ background: OM.FLAG_COLORS[inqFlags.get(r.id)!.color] }} data-inquiry-flag-chip>{inqFlags.get(r.id)!.name}</span>}
                Inquiry {r.id}, {fmt(r.createdAt)}
              </span>
            </div>
            {(scoring || li.utmFrom(r.sourcePage).source) && (
              <p className="mt-1 text-sm" data-inquiry-insights>
                {scoring && (() => {
                  const sc = li.leadScore(r, today);
                  return <span data-lead-score={sc.score} title={sc.why.join(", ")} className="mr-3 rounded bg-amber-100 px-2 py-0.5 font-semibold">{sc.label}, {sc.score}</span>;
                })()}
                {li.utmFrom(r.sourcePage).source && <span data-lead-source>Came from: {li.leadSource(r.sourcePage)}{li.utmFrom(r.sourcePage).campaign ? ` (${li.utmFrom(r.sourcePage).campaign})` : ""}</span>}
              </p>
            )}
            {r.duplicateOf && <p data-inquiry-duplicate className="mt-1 text-sm text-amber-700">Same phone or email as inquiry {r.duplicateOf} (kept; no second alert).</p>}
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div><dt className="inline font-medium">Phone: </dt><dd className="inline"><a href={`tel:${r.phone}`} className="underline">{r.phone}</a></dd></div>
              {r.email && <div><dt className="inline font-medium">Email: </dt><dd className="inline">{r.email}</dd></div>}
              {r.eventDate && <div><dt className="inline font-medium">Event Date: </dt><dd className="inline">{r.eventDate}</dd></div>}
              {r.town && <div><dt className="inline font-medium">Town: </dt><dd className="inline">{r.town}</dd></div>}
              {r.address && <div><dt className="inline font-medium">Address: </dt><dd className="inline">{r.address}</dd></div>}
              {r.location && <div><dt className="inline font-medium">Location: </dt><dd className="inline">{r.location}</dd></div>}
              {r.attendance && <div><dt className="inline font-medium">About How Many: </dt><dd className="inline">{r.attendance}</dd></div>}
              {r.kind === "organization" && <div><dt className="inline font-medium">Purchase Order: </dt><dd className="inline">{r.poRequired ? "Needed" : "Not needed"}</dd></div>}
              {r.interest && <div><dt className="inline font-medium">Interested In: </dt><dd className="inline">{r.interest}</dd></div>}
              {r.callbackTime && <div><dt className="inline font-medium">Best Time to Call: </dt><dd className="inline">{r.callbackTime}</dd></div>}
              <div><dt className="inline font-medium">Texts About the Order: </dt><dd className="inline">{r.orderTextsAsked ? "Asked" : "Not asked"}</dd></div>
              <div><dt className="inline font-medium">Offers by Text: </dt><dd className="inline">{r.promoTextsAsked ? "Asked (sign them up the approved way)" : "Not asked"}</dd></div>
            </dl>
            {r.message && <p className="mt-2 whitespace-pre-wrap rounded bg-gray-50 p-2 text-sm">{r.message}</p>}
            {photoKeysIn(r.message).length > 0 && (
              <p className="mt-1 flex flex-wrap gap-3 text-sm" data-inquiry-photo-links>
                {photoKeysIn(r.message).map((k, i) => (
                  <a key={k} href={`${PHOTO_LINK}${encodeURIComponent(k)}`} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">
                    Open Photo {i + 1}
                  </a>
                ))}
              </p>
            )}
            <p className="mt-2 text-sm">
              Status: <strong data-inquiry-status>{INQUIRY_STATUS_LABELS[r.status as InquiryStatus] ?? r.status}</strong>. Assigned to: {staffName(r.assignedTo)}.
              {r.customerId ? <> Customer: <Link className="underline" href={`/admin/customers/${r.customerId}`}>Customer {r.customerId}</Link>.</> : null}
              {" "}
              <Link className="underline" href={`/admin/pos${r.eventDate ? `?date=${r.eventDate}` : ""}`} data-inquiry-start-order>Start Order</Link>
            </p>
            {heldBy?.get(r.id)?.length ? (
              <p className="mt-2 text-sm" data-inquiry-held-by>
                Held by{" "}
                {heldBy.get(r.id)!.map((q, j) => <span key={q.id}>{j ? ", " : ""}<Link className="underline" href={`/admin/quote-tools?id=${q.id}`}>{q.number ?? `Quote ${q.id}`}</Link></span>)}.
              </p>
            ) : null}
            {r.staffNotes && <p className="mt-2 whitespace-pre-wrap text-sm"><span className="font-medium">Staff notes: </span>{r.staffNotes}</p>}
            <form action={changeInquiryAction} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
              <input type="hidden" name="id" value={r.id} />
              <label className="flex flex-col">Status
                <select name="status" defaultValue={r.status} className="rounded border px-2 py-1">
                  {INQUIRY_STATUSES.map((x) => <option key={x} value={x}>{INQUIRY_STATUS_LABELS[x]}</option>)}
                </select>
              </label>
              <label className="flex flex-col">Assigned To
                <select name="assignedTo" defaultValue={r.assignedTo ? String(r.assignedTo) : "none"} className="rounded border px-2 py-1">
                  <option value="none">Nobody</option>
                  {staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
              {matches[i].length > 0 && (
                <span className="flex flex-col">
                  <label className="flex flex-col">Same Customer?
                    <select name="customerId" className="rounded border px-2 py-1">
                      {matches[i].map((c) => <option key={c.id} value={c.id}>{c.name || "No name"} ({c.phone})</option>)}
                    </select>
                  </label>
                  <label className="mt-1 flex items-center gap-1"><input type="checkbox" name="customerConfirm" /> I Checked It Is the Same Person</label>
                </span>
              )}
              <label className="flex grow flex-col">Add a Note
                <input name="note" maxLength={2000} className="rounded border px-2 py-1" />
              </label>
              <button type="submit" className="rounded bg-gray-900 px-4 py-1.5 font-semibold text-white">Save</button>
            </form>
            {flagsOn && (
              <form action={setInquiryFlagAction} className="mt-2 flex flex-wrap items-end gap-2 text-sm" data-inquiry-flag>
                <input type="hidden" name="id" value={r.id} />
                <label className="flex flex-col">Attention Flag
                  <select name="flag" defaultValue={inqFlags.get(r.id)?.name ?? ""} className="rounded border px-2 py-1">
                    <option value="">No Flag</option>
                    {flagList.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
                  </select>
                </label>
                <button type="submit" className="rounded border px-3 py-1">Save Flag</button>
              </form>
            )}
            {tasksOn && (
              <div className="mt-3 rounded border border-dashed p-2 text-sm" data-inquiry-tasks>
                {(taskMap.get(r.id) ?? []).length > 0 && (
                  <ul className="mb-2 space-y-0.5">
                    {(taskMap.get(r.id) ?? []).map((t: { id: number; title: string; dueDate: string | null; dueTime: string | null; status: string }) => (
                      <li key={t.id} data-inquiry-task={t.id}>
                        <Link className="underline" href={`/admin/tasks/${t.id}`}>{t.title}</Link>
                        {t.dueDate ? `, ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ""}` : ""}
                        {t.status === "done" ? " (done)" : ""}
                      </li>
                    ))}
                  </ul>
                )}
                <form action={addInquiryTaskAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  <label className="flex flex-col">Add
                    <select name="kind" defaultValue="task" className="rounded border px-2 py-1">
                      <option value="task">Task</option>
                      <option value="appointment">Appointment</option>
                    </select>
                  </label>
                  <label className="flex grow flex-col">What to Do
                    <input name="title" required maxLength={200} className="rounded border px-2 py-1" />
                  </label>
                  <label className="flex flex-col">Date
                    <input type="date" name="date" className="rounded border px-2 py-1" />
                  </label>
                  <label className="flex flex-col">Time
                    <input type="time" name="time" className="rounded border px-2 py-1" />
                  </label>
                  <button type="submit" className="rounded border border-gray-900 px-3 py-1 font-semibold">Add</button>
                </form>
              </div>
            )}
            <details className="mt-2 text-xs text-gray-600">
              <summary>History</summary>
              <ul className="mt-1 space-y-0.5">
                {((r.history as HistoryLine[]) ?? []).map((h, j) => <li key={j}>{fmt(new Date(h.at))}: {h.by}, {h.what}</li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
