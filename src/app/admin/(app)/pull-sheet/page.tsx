import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isValidISO } from "@/lib/dates";
import { staffToday } from "@/lib/mutze-night";
import { trustedMsg } from "@/lib/url-message";
import { db, schema } from "@/lib/db";
import DualDate from "@/components/DualDate";
import { orderPath } from "@/lib/order-path";
import { setClosedAction, setStageAction } from "./actions";
import { orderNumber } from "@/lib/order-number";

export const metadata = { title: "Pull Sheet · Admin" };

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, pull sheets): A448 A449 A451 A453 A454 A455 A456 A457 A459 A462 A577
 * A579 A769. Only while pullSheetOn is on (Off = this page is not found). Owner and Secretary; nothing is sent.
 */
export default async function PullSheetPage({ searchParams }: { searchParams: Promise<{ d?: string; driver?: string; by?: string; from?: string; to?: string; pm?: string; pms?: string }> }) {
  const staff = await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const P = await import("@/lib/pull-sheet");
  if (!P.pullSheetOn(st)) notFound();
  const sp = await searchParams;
  const day = sp.d && isValidISO(sp.d) ? sp.d : staffToday(new Date(), st.mutzeNightCutoff);
  const driver = sp.driver && /^\d{1,9}$/.test(sp.driver) ? Number(sp.driver) : null;
  const stops = await P.pullSheet(day, st, { driverId: driver, split: st.pullSplitMultiples === true });
  const stages = P.stagesOf(st);
  const img = st.pullSheetImageSize === "large" ? "h-20 w-20" : st.pullSheetImageSize === "small" ? "h-10 w-10" : null;
  const team = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).orderBy(schema.adminUsers.name);
  const teamName = new Map(team.map((t) => [t.id, t.name]));
  const back = new URLSearchParams({ d: day, ...(driver ? { driver: String(driver) } : {}), ...(sp.by === "category" ? { by: "category" } : {}) }).toString();
  const msg = trustedMsg(sp.pm, sp.pms);
  const truck = P.onTheTruck(stops, st);
  let report: Awaited<ReturnType<typeof P.fulfillmentReport>> | null = null;
  let reportErr: string | null = null;
  if (sp.from || sp.to) {
    try {
      report = await P.fulfillmentReport(String(sp.from ?? ""), String(sp.to ?? ""));
    } catch (e) {
      if (!(e instanceof P.PullError)) throw e;
      reportErr = e.message;
    }
  }
  const excel = (await import("@/lib/export-buttons")).exportButtons(st).excel;
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Pull Sheet</h1>
      <form className="card no-print mb-4 flex flex-wrap items-end gap-3 p-4 text-sm" data-pull-filter>
        <label className="block"><span className="label">Day</span><input type="date" name="d" defaultValue={day} className="input" /></label>
        <label className="block"><span className="label">Team Member</span>
          <select name="driver" defaultValue={driver ? String(driver) : ""} className="input">
            <option value="">Everyone</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" name="by" value="category" defaultChecked={sp.by === "category"} /> Add up by Category</label>
        <button className="btn-dark" type="submit">Show</button>
        <a className="btn-ghost" href={`/api/admin/pull-sheet?${back}`} data-pull-csv>Download CSV</a>
        {excel && <a className="btn-ghost" href={`/api/admin/pull-sheet?${back}&format=xlsx`}>Download Excel</a>}
      </form>
      {msg && <p className="card mb-4 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <p className="mb-3 text-sm text-muted"><DualDate yi iso={day} /> · {stops.length} {stops.length === 1 ? "stop" : "stops"}</p>
      {sp.by === "category" &&
        (["delivery", "pickup"] as const).map((k) => {
          const groups = P.byCategory(stops, k);
          return groups.length ? (
            <section key={k} className="card mb-4 p-4 text-sm" data-pull-by-category={k}>
              <h2 className="text-lg font-extrabold">{k === "delivery" ? "Going Out" : "Coming Back"} by Category</h2>
              {groups.map((g) => (
                <div key={g.category} className="mt-2">
                  <h3 className="font-bold">{g.category}</h3>
                  <ul>{g.lines.map((l) => <li key={l.name}>{l.qty} × {l.name}</li>)}</ul>
                </div>
              ))}
            </section>
          ) : null;
        })}
      {stops.map((s) => (
        <section key={`${s.orderId}-${s.kind}`} className={`card mb-4 p-4 text-sm ${s.closed ? "opacity-70" : ""}`} data-pull-stop={`${s.orderId}-${s.kind}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold">
              <Link className="text-navy underline" href={orderPath(s.orderId)}>Order number {orderNumber(s.orderId)}</Link> · {s.kind === "delivery" ? "Going Out" : "Coming Back"}
              {s.time ? ` · ${s.time}` : ""}
              {s.customer ? ` · ${s.customer}` : ""}
              {s.driverId ? ` · ${teamName.get(s.driverId) ?? ""}` : ""}
            </h2>
            <form action={setClosedAction} className="no-print">
              <input type="hidden" name="day" value={day} /><input type="hidden" name="orderId" value={s.orderId} /><input type="hidden" name="stop" value={s.kind} /><input type="hidden" name="back" value={back} />
              <input type="hidden" name="close" value={s.closed ? "0" : "1"} />
              <button className="btn-ghost text-xs" type="submit">{s.closed ? "Open Again" : "Close (All Pulled)"}</button>
            </form>
          </div>
          {s.closed && <p className="text-xs font-bold text-[#13895C]">Closed</p>}
          <ul className="mt-2 space-y-1">
            {s.lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-2" data-pull-line={l.key}>
                {img && l.photo && <img src={l.photo} alt={l.name} className={`${img} rounded object-cover`} />}
                <span className={l.source === "item" ? "font-semibold" : ""}>{l.qty} × {l.name}</span>
                {l.source === "kit" && <span className="text-xs text-muted">(goes with it)</span>}
                {l.source === "extra" && <span className="text-xs text-muted">(not charged)</span>}
                {l.changed && <span className="rounded bg-sun px-1 text-xs font-bold text-navy" data-pull-changed>Changed Since Pulled</span>}
                <form action={setStageAction} className="no-print ml-auto flex items-center gap-1">
                  <input type="hidden" name="day" value={day} /><input type="hidden" name="orderId" value={s.orderId} /><input type="hidden" name="stop" value={s.kind} /><input type="hidden" name="key" value={l.key} /><input type="hidden" name="qty" value={l.qty} /><input type="hidden" name="back" value={back} />
                  <select name="stage" defaultValue={l.stage} className="input py-1 text-xs" aria-label={`Stage of ${l.name}`}>{stages.map((x) => <option key={x} value={x}>{x}</option>)}</select>
                  <button className="btn-ghost px-2 py-1 text-xs" type="submit">Save</button>
                </form>
                <span className="print-only">[{l.stage}]</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!stops.length && <p className="card p-6 text-muted">No deliveries or pickups on this day.</p>}
      {truck.length > 0 && (
        <section className="card mb-4 p-4 text-sm" data-on-the-truck>
          <h2 className="text-lg font-extrabold">Already on the Truck</h2>
          <p className="text-muted">Going out and at the last stage ({stages.at(-1)}), and pickups already picked up.</p>
          <ul>{truck.map((t, i) => <li key={i}>{t.qty} × {t.name} (Order number {orderNumber(t.orderId)})</li>)}</ul>
        </section>
      )}
      <section className="card no-print mb-4 p-4 text-sm" data-fulfillment-report>
        <h2 className="text-lg font-extrabold">Fulfillment Report</h2>
        <form className="mt-2 flex flex-wrap items-end gap-2">
          <input type="hidden" name="d" value={day} />
          <label className="block"><span className="label">From</span><input type="date" name="from" defaultValue={sp.from} className="input" /></label>
          <label className="block"><span className="label">To</span><input type="date" name="to" defaultValue={sp.to} className="input" /></label>
          <button className="btn-ghost" type="submit">Show Report</button>
        </form>
        {reportErr && <p className="mt-2 font-semibold">{reportErr}</p>}
        {report && (
          <table className="mt-3 w-full text-sm">
            <thead><tr><th className="th">Item</th><th className="th">Going Out</th><th className="th">Coming Back</th></tr></thead>
            <tbody>{report.map((r) => <tr key={r.name}><td className="td">{r.name}</td><td className="td">{r.out}</td><td className="td">{r.back}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      <p className="no-print text-xs text-muted">Signed in as {staff.name}. Nothing on this page changes an order, money or stock, and nothing is sent.</p>
    </div>
  );
}
