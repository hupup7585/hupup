import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { titleCase } from "@/lib/title-case";
import { FEATURE_SECTIONS, FEATURE_STATUSES, registerCounts, registerRows } from "@/lib/feature-register";

export const metadata = { title: "Feature Register | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * WF-215 / CR-B112 / CR-B157: every one of the 849 checklist items of the Complete Rental System specification with its
 * status, filtered by section and status. Owner only, read only; Off (featureRegisterPageOn) = not there.
 * The rows come from docs/sources/checklist-849.json and docs/feature-register-map.json, the same as docs/feature-register.md.
 */
export default async function FeatureRegisterPage({ searchParams }: { searchParams: Promise<{ section?: string; status?: string }> }) {
  await requireOwner("/admin/owner-settings/feature-register");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.featureRegisterPageOn !== true) notFound();
  const sp = await searchParams;
  const section = (FEATURE_SECTIONS as readonly string[]).includes(sp.section ?? "") ? (sp.section as string) : "";
  const status = (FEATURE_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as string) : "";
  const all = registerRows();
  const rows = all.filter((r) => (!section || r.section === section) && (!status || r.status === status));
  const { byStatus } = registerCounts(all);
  return (
    <div className="w-full">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › System
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Feature Register</h1>
      <p className="mb-4 mt-1 max-w-3xl text-muted">
        All 849 features of the checklist at the end of the Complete Rental System specification, one row each, so none is lost. Each row says whether it works today, is built behind a switch, is for a later phase, waits for your decision, was rejected, or still needs its section to check it. This page is read only.
      </p>
      <ul className="mb-4 flex flex-wrap gap-2 text-sm" data-register-counts>
        {FEATURE_STATUSES.map((s) => (
          <li key={s} className="rounded-full border px-3 py-1" data-register-count={s}>
            {titleCase(s)}: {byStatus[s] ?? 0}
          </li>
        ))}
      </ul>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3" data-register-filters>
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Section</span>
          <select name="section" defaultValue={section} className="input">
            <option value="">All Sections</option>
            {FEATURE_SECTIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Status</span>
          <select name="status" defaultValue={status} className="input">
            <option value="">All Statuses</option>
            {FEATURE_STATUSES.map((s) => (
              <option key={s} value={s}>{titleCase(s)}</option>
            ))}
          </select>
        </label>
        <button className="btn-ghost">Show</button>
      </form>
      <p className="mb-2 text-sm text-muted" data-register-shown>
        Showing {rows.length} of {all.length} features.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-feature-register>
          <thead>
            <tr>
              <th className="p-2">ID</th>
              <th className="p-2">Section</th>
              <th className="p-2">Feature</th>
              <th className="p-2">Status</th>
              <th className="p-2">Where</th>
              <th className="p-2">Test</th>
              <th className="p-2">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top" data-register-row={r.id}>
                <td className="p-2 font-semibold">{r.id}</td>
                <td className="p-2">{r.section}</td>
                <td className="p-2">
                  <span className="font-semibold">{r.name}</span>
                  <span className="block text-muted">{r.description}</span>
                </td>
                <td className="p-2" data-register-status={r.status}>{titleCase(r.status)}</td>
                <td className="p-2 break-all">{r.where}</td>
                <td className="p-2 break-all">{r.test}</td>
                <td className="p-2">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
