import { requireStaff } from "@/lib/auth";
import { PageHeader, Section } from "@/components/staff/ui";
import { getSettings } from "@/lib/settings";
import { loadWords, word } from "@/lib/customer-words";
import { REPORTS } from "@/lib/reports";
import { REPORT_COLUMNS, customReports } from "@/lib/custom-reports";
import { shownStatuses } from "@/lib/status-lists";
import { statusName } from "@/components/StatusBadge";
import CustomReportsEditor from "./CustomReportsEditor";
import { orderNumber } from "@/lib/order-number";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports · Hup Up Attractions", robots: { index: false } };

/** Item 71 (new plan, Abraham, Dec 2, 2026): every report this person may download, and (Owner) the Owner's own reports. */
export default async function ReportsPage(props: { searchParams?: Promise<{ from?: string; to?: string }> }) {
  const searchParams = props?.searchParams; // tests call the page with no props
  const me = await requireStaff(["owner", "secretary", "delivery"]);
  await loadWords();
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const mine = customReports(st);
  const sheetsOn = (await import("@/lib/export-buttons")).exportButtons(st).sheets;
  const builtIn = Object.entries(REPORTS).filter(([, r]) => r.roles.includes(me.role)).map(([key, r]) => ({ key, title: r.title }));
  const made = mine.filter((r) => r.on && (me.role === "owner" || r.roles.includes(me.role))).map((r) => ({ key: `custom-${r.id}`, title: r.name }));
  const link = (key: string, title: string) => (
    <li key={key} className="flex flex-wrap items-center gap-3 py-2" data-report-link={key}>
      <b className="min-w-[12rem]">{title}</b>
      <a className="text-navy underline" href={`/api/admin/export/${key}?format=xlsx`} download>Excel</a>
      <a className="text-navy underline" href={`/api/admin/export/${key}?format=csv`} download>CSV</a>
      {/* WB-38: a Google Sheets button when the Owner turns it on (off = today): the file to upload, and a new sheet */}
      {sheetsOn && (
        <span className="flex flex-wrap items-center gap-2" data-report-sheets>
          <a className="text-navy underline" href={`/api/admin/export/${key}?format=csv`} download>Google Sheets File</a>
          <a className="text-navy underline" href="https://sheets.new" target="_blank" rel="noopener noreferrer">Open Google Sheets</a>
        </span>
      )}
    </li>
  );
  return (
    <div className="w-full space-y-6">
      <PageHeader title="Reports" subtitle="Download a report as Excel or CSV. Bookkeeping reports are in Bookkeeping, Reports." />
      <Section title="Reports">
        <ul className="divide-y divide-line">
          {builtIn.map((r) => link(r.key, r.title))}
          {made.map((r) => link(r.key, r.title))}
        </ul>
        {!builtIn.length && !made.length && <p className="text-muted">No reports for you yet.</p>}
      </Section>
      {me.role !== "delivery" && (await (async () => {
        // New plan ED-28 (Dec 3, 2026): the delivery report from the driver steps; deliveryReportOn (Off = not shown)
        const CR = await import("@/lib/calendar-reports");
        if (!CR.deliveryReportOn(st)) return null;
        const { addDays, isValidISO, todayISO } = await import("@/lib/dates");
        const sp = (await searchParams) ?? {};
        const to = sp.to && isValidISO(sp.to) ? sp.to : todayISO();
        const from = sp.from && isValidISO(sp.from) && sp.from <= to ? sp.from : addDays(to, -29);
        const r = await CR.deliveryReport(from, to);
        const { dualDate, dualDateTime } = await import("@/lib/dual-date");
        const row = (name: string, x: typeof r.deliveries) => (
          <tr key={name}><td className="td font-semibold">{name}</td><td className="td">{x.done}</td><td className="td">{x.onTime} ({CR.pct(x.onTime, x.done)})</td><td className="td">{x.late}</td><td className="td">{x.notDone}</td></tr>
        );
        return (
          <Section title="Delivery Report">
            <form className="mb-3 flex flex-wrap items-end gap-2 text-sm" data-delivery-report-dates>
              <label className="block"><span className="label">From</span><input type="date" name="from" defaultValue={from} className="input" /></label>
              <label className="block"><span className="label">To</span><input type="date" name="to" defaultValue={to} className="input" /></label>
              <button className="btn-ghost" type="submit">Show</button>
            </form>
            <p className="mb-2 text-sm text-muted">{dualDate(from)} to {dualDate(to)}. On time means the driver marked it done on the day it was due. Not done means the day passed with no done step.</p>
            <table className="mb-4 w-full text-sm" data-delivery-report>
              <thead><tr><th className="th">Job</th><th className="th">Done</th><th className="th">On Time</th><th className="th">Late</th><th className="th">Not Done</th></tr></thead>
              <tbody>{row("Deliveries", r.deliveries)}{row("Pickups", r.pickups)}</tbody>
            </table>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="font-bold">Jobs Done per Person</h3>
                <ul className="text-sm">{r.perPerson.map((x) => <li key={String(x.userId)}>{x.name}: {x.deliveries} deliveries, {x.pickups} pickups</li>)}{!r.perPerson.length && <li className="text-muted">None.</li>}</ul>
                <h3 className="mt-3 font-bold">Stops Given to Each Driver</h3>
                <ul className="text-sm">{r.perDriverAssigned.map((x) => <li key={x.userId}>{x.name}: {x.stops}</li>)}{!r.perDriverAssigned.length && <li className="text-muted">None.</li>}</ul>
              </div>
              <div>
                <h3 className="font-bold">Problems Reported ({r.problems.length})</h3>
                <ul className="text-sm">{r.problems.slice(0, 30).map((x, i) => <li key={i}>Order number {orderNumber(x.orderId)}, {dualDateTime(x.at)}{x.note ? `: ${x.note}` : ""}</li>)}</ul>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">Not kept yet, so not on this report: {CR.NOT_RECORDED.join(", ")}. This report only reads the records; nobody can change them here.</p>
          </Section>
        );
      })())}
      {me.role === "owner" && (
        <Section title="Your Own Reports">
          <p className="mb-3 text-sm text-muted">Start from a report above, choose the columns and their order, a status, and who may download it. The reports above stay as they are.</p>
          <CustomReportsEditor
            initial={mine}
            bases={Object.keys(REPORT_COLUMNS).map((id) => ({ id, title: REPORTS[id].title, columns: REPORT_COLUMNS[id] }))}
            statuses={shownStatuses("order", st).map((id) => ({ id, name: statusName(id) }))}
            roleNames={{ owner: word("roles.owner"), secretary: word("roles.secretary"), delivery: word("roles.delivery") }}
          />
        </Section>
      )}
    </div>
  );
}
