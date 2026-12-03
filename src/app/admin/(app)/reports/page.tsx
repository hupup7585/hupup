import { requireStaff } from "@/lib/auth";
import { PageHeader, Section } from "@/components/staff/ui";
import { getSettings } from "@/lib/settings";
import { loadWords, word } from "@/lib/customer-words";
import { REPORTS } from "@/lib/reports";
import { REPORT_COLUMNS, customReports } from "@/lib/custom-reports";
import { shownStatuses } from "@/lib/status-lists";
import { statusName } from "@/components/StatusBadge";
import CustomReportsEditor from "./CustomReportsEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports · Hup Up Attractions", robots: { index: false } };

/** Item 71 (new plan, Abraham, Dec 2, 2026): every report this person may download, and (Owner) the Owner's own reports. */
export default async function ReportsPage() {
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
