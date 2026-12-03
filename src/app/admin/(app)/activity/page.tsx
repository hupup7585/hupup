import { requireOwner } from "@/lib/auth";
import DualDate from "@/components/DualDate";
import { activityRows, itemOf, whoOf, type ActivityFilters } from "@/lib/activity-log";

export const dynamic = "force-dynamic";

/** Owner: every audited action (sign-ins, bookings, consent, settings, staff, voicemail...), newest first. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<ActivityFilters> }) {
  await requireOwner("/admin/activity");
  const sp = await searchParams;
  const rows = await activityRows(sp);
  // deep check A-32: the download takes exactly these filters
  const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string" && v) as [string, string][]);
  const show = (v: unknown) => {
    if (!v || (typeof v === "object" && !Object.keys(v as object).length)) return "";
    const s = JSON.stringify(v);
    return s.length > 160 ? s.slice(0, 157) + "..." : s;
  };
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Activity</h1>
      <p className="mb-5 text-muted">Who did what and when: sign-ins, bookings, consent, settings, staff and voicemail changes. Nothing in the activity log can be deleted, and its Books lines can't be changed.</p>
      <form className="card mb-5 grid gap-3 p-4 sm:grid-cols-[1fr_1fr_1fr_auto_auto_auto_auto]" data-activity-filters>
        <input name="who" defaultValue={sp.who} placeholder="Staff name" className="input" />
        <input name="what" defaultValue={sp.what} placeholder="Action (login, voicemail, settings...)" className="input" />
        <input name="order" defaultValue={sp.order} placeholder="Order number" inputMode="numeric" className="input" />
        <input name="from" type="date" defaultValue={sp.from} className="input" />
        <input name="to" type="date" defaultValue={sp.to} className="input" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="settings" value="1" defaultChecked={sp.settings === "1"} /> Settings Changes Only</label>
        <button className="btn-dark">Filter</button>
      </form>
      <p className="mb-3 flex flex-wrap gap-3 text-sm" data-activity-export>
        <a className="font-semibold text-navy underline" href={`/api/admin/activity/export?${q.toString()}${q.toString() ? "&" : ""}format=xlsx`}>Download Excel</a>
        <a className="font-semibold text-navy underline" href={`/api/admin/activity/export?${q.toString()}${q.toString() ? "&" : ""}format=csv`}>Download CSV</a>
        <span className="text-muted">The download has every entry these filters find (up to 20,000).</span>
      </p>
      <div className="card overflow-x-auto p-4">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-muted"><th className="py-2">When</th><th>Who</th><th>Action</th><th>Item</th><th>Details</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="whitespace-nowrap py-2"><DualDate yi at={r.created_at} /></td>
                <td>{whoOf(r)}{r.role ? <span className="text-muted"> · {r.role}</span> : null}</td>
                <td className="font-semibold">{r.action.replace(/[._]/g, " ")}</td>
                <td>{itemOf(r)}</td>
                <td className="max-w-[360px] break-words font-mono text-xs text-muted">{show(r.after) || show(r.before)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="py-6 text-center text-muted">Nothing found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
