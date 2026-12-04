import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { db, schema } from "@/lib/db";
import { orderPath } from "@/lib/order-path";
import { staffToday } from "@/lib/mutze-night";
import { dualDateTime } from "@/lib/dual-date";
import { decideAction, positionAction, safetyAction, surveyAction } from "./actions";
import { orderNumber } from "@/lib/order-number";

export const metadata = { title: "Team · Admin" };

/** New plan A615 A619 A627 A628 A629 A630 A632 (Dec 3, 2026): the office's Team page. Not found while every switch is Off. */
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ tm?: string; tms?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const L = await import("@/lib/staff-extras");
  if (!L.anyStaffExtrasOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.tm, sp.tms);
  const team = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role }).from(schema.adminUsers).orderBy(schema.adminUsers.name);
  const name = (id: number | null) => team.find((t) => t.id === id)?.name ?? "Someone";
  const requests = [
    ...(L.staffShiftsOn(st) ? [...(await L.entries("shift_take", { status: "open" })), ...(await L.entries("shift_offer", { status: "open" }))] : []),
    ...(L.staffTimeOffOn(st) ? await L.entries("time_off", { status: "open" }) : []),
  ];
  const training = L.staffTrainingOn(st) ? await L.entries("training") : [];
  const today = staffToday(new Date(), st.mutzeNightCutoff);
  const safetySoon = L.staffSafetyOn(st) ? await L.safetyDueSoon(today) : [];
  const safetyAll = L.staffSafetyOn(st) ? await L.entries("safety", { status: "open" }) : [];
  const surveys = L.staffSurveyOn(st) ? await L.entries("survey") : [];
  const reports = L.staffEventReportOn(st) ? await L.entries("event_report") : [];
  const positions = L.staffPositionsOn(st) ? L.positionsList(st) : [];
  const posOf = L.staffPositionsOn(st) ? await L.positionsOf() : new Map<number, string>();
  const describe = (e: (typeof requests)[number]) =>
    e.kind === "time_off"
      ? `${name(e.userId)} asks for time off ${e.data.from} to ${e.data.to}${e.data.reason ? ` (${e.data.reason})` : ""}`
      : e.kind === "shift_take"
        ? `${name(e.userId)} asks to take the ${e.data.stop} of Order number ${e.orderId ? orderNumber(e.orderId) : ""}`
        : `${name(e.userId)} offers the ${e.data.stop} of Order number ${e.orderId ? orderNumber(e.orderId) : ""}${e.data.takenBy ? `, taken by ${name(Number(e.data.takenBy))}` : ", nobody has taken it yet"}`;
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Team</h1>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      {(L.staffShiftsOn(st) || L.staffTimeOffOn(st)) && (
        <section className="card mb-4 p-4 text-sm" data-team-requests>
          <h2 className="text-lg font-extrabold">Requests</h2>
          {requests.length === 0 && <p className="text-muted">No open requests.</p>}
          <ul className="space-y-2">
            {requests.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">
                <span>{describe(e)}</span>
                <span className="text-xs text-muted">{dualDateTime(e.createdAt)}</span>
                {[["1", "Approve"], ["0", "Decline"]].map(([v, l]) => (
                  <form key={v} action={decideAction}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="approve" value={v} /><button className="btn-ghost px-2 py-1 text-xs" type="submit">{l}</button></form>
                ))}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Approving a stop request makes that person the stop&apos;s driver. Time off is only recorded here.</p>
        </section>
      )}
      {L.staffPositionsOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-team-positions>
          <h2 className="text-lg font-extrabold">Positions</h2>
          {positions.length === 0 && <p className="text-muted">Add positions in Settings (Team Positions), one a line.</p>}
          <ul className="space-y-1">
            {team.map((t) => (
              <li key={t.id}>
                <form action={positionAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="userId" value={t.id} />
                  <span className="w-40 font-semibold">{t.name}</span>
                  <select name="position" defaultValue={posOf.get(t.id) ?? ""} className="input py-1" aria-label={`Position of ${t.name}`}>
                    <option value="">No Position</option>
                    {positions.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <button className="btn-ghost px-2 py-1 text-xs" type="submit">Save</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      {L.staffSafetyOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-team-safety>
          <h2 className="text-lg font-extrabold">Safety Records</h2>
          {safetySoon.length > 0 && <p className="font-semibold text-coral-dark">Running out within 30 days: {safetySoon.map((e) => `${name(e.userId)}, ${e.data.what} (${e.data.expires})`).join("; ")}</p>}
          <ul className="my-2">{safetyAll.map((e) => <li key={e.id}>{name(e.userId)}: {String(e.data.what)}, done {String(e.data.done)}{e.data.expires ? `, runs out ${e.data.expires}` : ""}</li>)}</ul>
          <form action={safetyAction} className="flex flex-wrap items-end gap-2">
            <label className="block"><span className="label">Team Member</span><select name="userId" className="input" required>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label className="block"><span className="label">What</span><input name="what" maxLength={80} required className="input" /></label>
            <label className="block"><span className="label">Done On</span><input type="date" name="done" required className="input" /></label>
            <label className="block"><span className="label">Runs Out On</span><input type="date" name="expires" className="input" /></label>
            <button className="btn-ghost" type="submit">Add Record</button>
          </form>
        </section>
      )}
      {L.staffTrainingOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-team-training>
          <h2 className="text-lg font-extrabold">Training</h2>
          <p className="text-muted">Training items: {L.trainingItems(st).map((t) => t.title).join(", ") || "none yet (Settings, Team Training List)"}. Workers take them from Deliveries.</p>
          <ul className="mt-2">{training.slice(0, 50).map((e) => <li key={e.id}>{name(e.userId)}: {String(e.data.title)}, {e.data.passed ? "passed" : "not passed"} ({dualDateTime(e.createdAt)})</li>)}</ul>
        </section>
      )}
      {L.staffSurveyOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-team-survey>
          <h2 className="text-lg font-extrabold">Post-Event Survey</h2>
          <form action={surveyAction} className="flex flex-wrap items-end gap-2">
            <label className="block"><span className="label">Order Number</span><input name="orderId" inputMode="numeric" required className="input w-32" /></label>
            <label className="block"><span className="label">How It Went (1 to 5)</span><select name="rating" className="input">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            <label className="block grow"><span className="label">Note</span><input name="note" maxLength={500} className="input" /></label>
            <button className="btn-ghost" type="submit">Save Survey</button>
          </form>
          <ul className="mt-2">{surveys.slice(0, 50).map((e) => <li key={e.id}><Link className="text-navy underline" href={orderPath(Number(e.orderId))}>Order number {e.orderId ? orderNumber(Number(e.orderId)) : ""}</Link>: {String(e.data.rating)} of 5{e.data.note ? `, ${e.data.note}` : ""}</li>)}</ul>
        </section>
      )}
      {L.staffEventReportOn(st) && (
        <section className="card mb-4 p-4 text-sm" data-team-reports>
          <h2 className="text-lg font-extrabold">Event Reports</h2>
          {reports.length === 0 && <p className="text-muted">No reports yet. Workers write them from Deliveries.</p>}
          <ul className="space-y-1">{reports.slice(0, 50).map((e) => <li key={e.id}><Link className="text-navy underline" href={orderPath(Number(e.orderId))}>Order number {e.orderId ? orderNumber(Number(e.orderId)) : ""}</Link>, {name(e.userId)}{e.data.problem ? " (problem)" : ""}: {String(e.data.text)}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
