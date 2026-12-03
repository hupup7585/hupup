import { TZ as BUSINESS_TZ } from "@/lib/dates";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Link from "next/link";
import { recentCalls } from "@/lib/admin-queries";
import { formatPhone } from "@/lib/phone";
import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/orders";
import { requireStaff } from "@/lib/auth";
import { blockCallerAction } from "../settings/blocking-actions";
import { StatusBadge } from "@/components/StatusBadge";
import DualDate from "@/components/DualDate";
import SectionNotActive from "@/components/SectionNotActive";
import { safeSection } from "@/lib/safe-section";
import { writtenShabbos } from "@/lib/written-shabbos"; // deep check Nov 30 15:00 C21
import CallYiddishDay from "@/components/CallYiddishDay";
import { callJourneys, type JourneyEvent } from "@/lib/call-journey";
import { journeyLines, stepHelp } from "@/lib/journey-labels";
import { PROMPTS } from "@/lib/ivr/prompts";
import { orderPath } from "@/lib/order-path";

const KIND_STYLE: Record<string, string> = {
  step: "bg-bg text-muted",
  category_heard: "bg-[#E5F3FF] text-[#1170C0]",
  item_heard: "bg-[#E5F3FF] text-[#1170C0]",
  item_details: "bg-[#E5F3FF] text-[#1170C0]",
  item_added: "bg-[#E3F8EF] text-[#13895C]",
  date_asked: "bg-[#FFF4D6] text-[#A87800]",
  date_closed: "bg-[#FFE6E4] text-[#C83A2F]",
  date_unclear: "bg-[#FFE6E4] text-[#C83A2F]",
  unavailable: "bg-[#FFE6E4] text-[#C83A2F]",
  typed: "bg-[#F1E8FF] text-[#6B3FB8]",
  said: "bg-[#F1E8FF] text-[#6B3FB8]",
  booking_finished: "bg-[#E3F8EF] text-[#13895C]",
  hung_up: "bg-[#123D73] text-white",
};
const KIND_TAG: Record<string, string> = {
  step: "Menu", category_heard: "Category", item_heard: "Item", item_details: "Details", item_added: "Added", date_asked: "Date",
  date_closed: "Closed day", date_unclear: "Date unclear", unavailable: "Unavailable", typed: "Typed", said: "Said", booking_finished: "Booked", hung_up: "Ended",
};

/**
 * Short lines (Abraham, Nov 28, 2026, 11:30 PM): each menu or step in at most six plain words, with the key or value;
 * the technical text (box numbers, slot names, recorded or live voice) only behind "Details", for the Owner.
 */
function Timeline({ events, start, owner, catalog, names }: { events: JourneyEvent[]; start: Date; owner: boolean; catalog: Record<string, string>; names: Record<string, string> }) {
  if (!events.length) return <p className="text-xs text-muted">No step-by-step record for this call (calls before Nov 8, 2026 only have the outcome).</p>;
  return (
    <ol className="space-y-1.5" data-timeline>
      {journeyLines(events, catalog, names).map((e) => {
        const secs = Math.max(0, Math.round((e.at.getTime() - start.getTime()) / 1000));
        return (
          <li key={e.id} className="flex min-w-0 items-start gap-2 text-xs" data-journey-line>
            <span className="w-12 shrink-0 pt-0.5 text-right font-mono text-muted">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>
            <span className={`shrink-0 rounded px-1.5 py-0.5 font-bold ${KIND_STYLE[e.kind] ?? "bg-bg"}`}>{KIND_TAG[e.kind] ?? e.kind}</span>
            <span className="min-w-0 break-words">
              {e.text}
              {owner && (
                <details className="inline-block align-top" data-journey-details>
                  <summary className="ml-2 inline cursor-pointer text-[10px] font-semibold text-muted underline">Details</summary>
                  <span className="mt-1 block whitespace-pre-wrap rounded bg-bg p-1.5 font-mono text-[10px] text-muted">{e.details.join("\n")}</span>
                </details>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}


import { CALL_OUTCOME_CLASS, callOutcomeName } from "@/lib/call-outcomes";

export const metadata = { title: "Call log · Hup Up Attractions", robots: { index: false } };

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names in the Owner's words (Settings > Wording)
  const staff = await requireStaff(["owner", "secretary"]);
  const { q } = await searchParams;
  const calls = await recentCalls(100, q);
  // New plan (Rental spec 10.2, #28): which phones rang and who answered, with Admin "callStatsMore" on (off)
  const ringLog = ((await (await import("@/lib/settings")).getSettings()) as { callStatsMore?: unknown }).callStatsMore === true;
  const livePopup = ((await (await import("@/lib/settings")).getSettings()) as { callerPopup?: unknown }).callerPopup === true; // new plan C2 (off)
  const dndLink = staff.role === "owner" || ((await (await import("@/lib/settings")).getSettings()) as { staffDndWho?: unknown }).staffDndWho === "staff"; // new plan C1: the Do Not Disturb page
  const identityOn = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).identityCheckOn === true; // new plan WF-4.2-8
  const journeySection = await safeSection("call journeys", callJourneys(calls.map((c) => c.call_sid)));
  // CR-B85: with "More Call Statistics" on, the calls placed from Admin are listed too, marked Outgoing
  const outgoing = ringLog ? await (await import("@/lib/outgoing-calls")).outgoingCalls(50) : [];
  const journeys = journeySection.ok ? journeySection.value : new Map<string, JourneyEvent[]>();
  const tz = BUSINESS_TZ;
  // Q54 (Abraham, Dec 1, 2026): the phone menus by their current names (renamed by the Owner in Phone System > Menu Names)
  const mn = await import("@/lib/menu-names");
  const names = mn.stepNames(await mn.loadMenuNames());
  const canRename = await (await import("@/lib/staff-perms")).can(staff, "action:renameMenus");
  const catalog: Record<string, string> = Object.fromEntries(Object.entries(PROMPTS).map(([k, v]) => [k, writtenShabbos((v as { label: string }).label)]));
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Call Log</h1>
      {(livePopup || dndLink) && (
        <p className="mb-2 flex gap-4 text-sm" data-live-link>
          {livePopup && <Link href="/admin/phone/live" className="font-semibold text-navy underline">Calls on the Line</Link>}
          {dndLink && <Link href="/admin/phone/dnd" className="font-semibold text-navy underline">Do Not Disturb</Link>}
        </p>
      )}
      {!journeySection.ok && <SectionNotActive title="Call Journeys" reason={journeySection.reason} />}
      <p className="mb-5 text-muted">Every call to the hotline (times are Eastern time). Callers who hung up with items in their cart are marked so you can call them back. Open &ldquo;Journey&rdquo; on a call to see every menu, key, item, date and answer, and where the caller hung up.</p>
      <details className="mb-4 text-sm" data-journey-help>
        <summary className="cursor-pointer font-semibold text-navy">What the Journey Lines Mean</summary>
        <p className="mt-2 text-muted">Each line says in a few words which menu or step the caller reached, with the key they pressed or what they entered. The Owner can open Details on a line to see the technical record (which recordings played, the phone system&rsquo;s step names) when something needs checking.</p>
        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {stepHelp().map((h) => (
            <div key={h.label}><dt className="inline font-semibold">{h.label}:</dt> <dd className="inline text-muted">{h.meaning}</dd></div>
          ))}
        </dl>
      </details>
      {canRename && (
        <p className="mb-3 text-sm">
          <Link href="/admin/phone/menu-names" className="font-semibold text-navy underline">Rename Menus</Link> <span className="text-muted">(the names the call log shows; callers never hear them)</span>
        </p>
      )}
      <form className="mb-3 flex w-full gap-2" role="search" data-call-search>
        <input name="q" defaultValue={q} placeholder="Search a phone number or name" aria-label="Search calls" className="input" />
        <button className="btn-ghost">Search</button>
        {q && <Link href="/admin/calls" className="btn-ghost">Clear</Link>}
      </form>
      {q && !calls.length && <p className="mb-3 text-muted">No calls match &ldquo;{q}&rdquo;.</p>}
      <div className="card overflow-x-auto p-4">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr><th className="th">When</th><th className="th">Caller</th><th className="th">Name</th><th className="th">Outcome</th><th className="th">Order</th><th className="th">Duration</th></tr>
          </thead>
          <tbody>
            {calls.map((c) => {
              const label = callOutcomeName(c.outcome);
              const cls = CALL_OUTCOME_CLASS[c.outcome] ?? "bg-bg";
              const dur = c.ended_at ? Math.round((new Date(c.ended_at).getTime() - new Date(c.started_at).getTime()) / 1000) : null;
              const ev = journeys.get(c.call_sid) ?? [];
              return [
                <tr key={c.call_sid} className="hover:bg-bg">
                  <td className="td whitespace-nowrap"><DualDate at={c.started_at} /><br /><CallYiddishDay at={c.started_at} /></td>
                  <td className="td">
                    {c.from_number ? <a className="text-navy underline-offset-2 hover:underline" href={`tel:${c.from_number}`}>{formatPhone(c.from_number)}</a> : "Unknown"}
                    {staff.role === "owner" && c.from_number && (
                      <form action={blockCallerAction.bind(null, c.from_number)} className="inline">
                        <ConfirmSubmit message={`Block ${formatPhone(c.from_number)}? Calls from this number will hear a busy signal.`} className="ml-2 text-xs font-semibold text-muted hover:text-[#C83A2F]" title="Blocked callers hear a busy signal (Phone settings, Caller blocking)">Block</ConfirmSubmit>
                      </form>
                    )}
                  </td>
                  <td className="td">{c.customer_name ?? "—"}</td>
                  <td className="td"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${cls}`}>{label}</span></td>
                  <td className="td">
                    {c.order_id ? (
                      <Link href={identityOn ? `${orderPath(c.order_id)}?call=${encodeURIComponent(c.call_sid)}` : orderPath(c.order_id)} className="flex items-center gap-2">
                        <b className="text-navy underline-offset-2 hover:underline">Order Number {orderNumber(c.order_id)}</b>
                        {c.order_status && <StatusBadge status={c.order_status} />}
                        {c.subtotal_cents ? <span className="text-muted">{formatMoney(c.subtotal_cents)}</span> : null}
                      </Link>
                    ) : "—"}
                  </td>
                  <td className="td text-muted">{dur === null ? (c.status === "in_progress" ? "On the line" : "—") : `${Math.floor(dur / 60)}m ${dur % 60}s`}</td>
                </tr>,
                <tr key={`${c.call_sid}-j`} className="border-b border-line">
                  <td colSpan={6} className="px-3 pb-3">
                    {ringLog && c.rang && c.rang.length > 0 && (
                      <p className="mb-1 text-xs" data-call-rang>
                        <b>Rang:</b> {[...new Map(c.rang.map((r) => [r.phone, r])).values()].map((r) => `${r.label || formatPhone(r.phone)} (${formatPhone(r.phone)})`).join(", ")}
                        {" · "}
                        <b>Answered:</b> {c.answered_by ? `${c.rang.find((r) => r.phone === c.answered_by)?.label || formatPhone(c.answered_by)}${c.answered_at && c.first_ring_at ? `, after ${Math.max(0, Math.round((Number(c.answered_at) - Number(c.first_ring_at)) / 1000))} sec` : ""}` : "no one"}
                      </p>
                    )}
                    {c.recording_text && (
                      <p className="mb-1 text-xs" data-call-transcript>
                        <b>Recording, Typed Up:</b> {c.recording_text}
                      </p>
                    )}
                    {mn.menusInOrder(ev, names).length > 0 && (
                      <p className="mb-1 text-xs" data-call-menus>
                        <b>Menus:</b> {mn.menusInOrder(ev, names).join(" → ")}
                      </p>
                    )}
                    <details>
                      <summary className="cursor-pointer text-xs font-bold text-navy">Journey ({ev.filter((e) => e.kind !== "step").length} events, {ev.filter((e) => e.kind === "step").length} steps)</summary>
                      <div className="mt-2">
                        <Timeline events={ev} start={new Date(c.started_at)} owner={staff.role === "owner"} catalog={catalog} names={names} />
                      </div>
                    </details>
                  </td>
                </tr>,
              ];
            })}
            {calls.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-muted">No calls yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {ringLog && (
        <section className="card mt-4 overflow-x-auto p-4" data-outgoing-calls>
          <h2 className="mb-1 text-lg font-black">Outgoing Calls</h2>
          <p className="mb-2 text-sm text-muted">The calls above are all incoming (to the hotline). These are the calls placed from Admin, showing the business&rsquo;s callback number.</p>
          {outgoing.length === 0 ? (
            <p className="text-sm text-muted">No outgoing calls yet.</p>
          ) : (
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr><th className="th">When</th><th className="th">Direction</th><th className="th">Number Called</th><th className="th">Placed With</th></tr>
              </thead>
              <tbody>
                {outgoing.map((o, i) => (
                  <tr key={i} data-outgoing-call>
                    <td className="td whitespace-nowrap"><DualDate at={o.at} /></td>
                    <td className="td">Outgoing</td>
                    <td className="td">{o.to ? formatPhone(o.to) : "—"}</td>
                    <td className="td">{o.how}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
