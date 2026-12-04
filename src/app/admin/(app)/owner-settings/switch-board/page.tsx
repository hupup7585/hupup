import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { OWNER_ALERT_LIST, loadAlerts, routeOf } from "@/lib/owner-alert-routes";
import { CODE_SWITCHES, CODE_SWITCHES_KEY, parseOverrides } from "@/lib/code-switches";
import { PAID_SWITCHES } from "@/lib/feature-approvals";
import { SOURCE_LABEL, filterSwitchRows, switchBoardRows, switchCounts, type SwitchFilter, type SwitchSource } from "@/lib/switch-board";

export const metadata = { title: "Switch Board | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

type SP = { q?: string; state?: string; group?: string; source?: string };
const STATES = [["", "All"], ["on", "On"], ["off", "Off"], ["changed", "Changed From the Start"], ["paid", "Costs Money"]] as const;

/** Admin ideas #14 and #15 (Dec 4, 2026): every On/Off switch in one list, with search. Owner only, read only. */
export default async function SwitchBoardPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireOwner("/admin/owner-settings/switch-board");
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const alerts = await loadAlerts();
  const overrides = parseOverrides(st[CODE_SWITCHES_KEY]);
  const rows = switchBoardRows(configDefs(), st, { list: OWNER_ALERT_LIST, routeOf: (id) => routeOf(alerts, id) }, { list: CODE_SWITCHES, value: (id, today) => (Object.hasOwn(overrides, id) ? overrides[id] : today) }, PAID_SWITCHES);
  const groups = [...new Set(rows.map((r) => r.group))].sort();
  const f: SwitchFilter = {
    q: (sp.q ?? "").slice(0, 100),
    state: (STATES.find(([k]) => k === sp.state)?.[0] ?? "") as SwitchFilter["state"],
    group: groups.includes(sp.group ?? "") ? sp.group : "",
    source: (["setting", "alert", "code"].includes(sp.source ?? "") ? sp.source : "") as "" | SwitchSource,
  };
  const shown = filterSwitchRows(rows, f);
  const n = switchCounts(rows);
  return (
    <div className="w-full">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Switch Board</p>
      <h1 className="text-2xl font-black sm:text-3xl">Switch Board</h1>
      <p className="mb-4 mt-1 text-muted">Every On/Off switch in Admin, with what it is now. Nothing is changed here: press Change to open the page that changes it, with its own checks.</p>
      <p className="mb-3 text-sm" data-switch-counts>{n.all} switches: {n.on} on, {n.off} off, {n.changed} changed from the start, {n.paidOn} that cost money on.</p>
      <form className="mb-4 flex flex-wrap items-end gap-2" method="get" data-switch-search>
        <label className="grid gap-1 text-sm font-semibold">Search<input name="q" defaultValue={f.q} className="input min-h-11" placeholder="Name of a switch" /></label>
        <label className="grid gap-1 text-sm font-semibold">Show
          <select name="state" defaultValue={f.state} className="input min-h-11">{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Kind
          <select name="source" defaultValue={f.source} className="input min-h-11"><option value="">All</option>{(Object.keys(SOURCE_LABEL) as SwitchSource[]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Section
          <select name="group" defaultValue={f.group} className="input min-h-11"><option value="">All</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select>
        </label>
        <button className="btn min-h-11" type="submit">Search</button>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-switch-table>
          <thead><tr className="text-left"><th className="p-2">Switch</th><th className="p-2">Section</th><th className="p-2">Kind</th><th className="p-2">Now</th><th className="p-2">At the Start</th><th className="p-2"></th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.source}:${r.key}`} className="border-t border-line" data-switch-row={r.key}>
                <td className="p-2"><span className="font-semibold">{r.label}</span>{r.paid && <span className="ml-1 text-xs font-semibold">(Costs Money)</span>}<div className="text-xs text-muted">{r.key}</div></td>
                <td className="p-2">{r.group}</td>
                <td className="p-2">{SOURCE_LABEL[r.source]}</td>
                <td className="p-2 font-bold">{r.on ? "On" : "Off"}</td>
                <td className="p-2">{r.startOn ? "On" : "Off"}{r.changed ? " (changed)" : ""}</td>
                <td className="p-2"><Link className="btn-ghost min-h-11" href={r.href}>Change</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <p className="text-sm text-muted">No switch matches.</p>}
    </div>
  );
}
