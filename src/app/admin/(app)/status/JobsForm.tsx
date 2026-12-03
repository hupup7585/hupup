"use client";

import { useState, useTransition } from "react";
import Segmented from "@/components/Segmented";
import { saveJobSettingsAction, undoJobSettingsAction, type JobsResult } from "./job-actions";

type Job = { name: string; locked: string };

export default function JobsForm({ jobs, initial, weekdays }: { jobs: readonly Job[]; initial: { off: string[]; backupWeekday: string; voicemailKeepDays: string; emails: string; fullHours?: string }; weekdays: readonly string[] }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<JobsResult | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<JobsResult>, reload = false) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && reload) location.reload();
    });
  return (
    <div className="space-y-4" data-jobs-form>
      <ul className="grid gap-2 sm:grid-cols-2">
        {jobs.map((j) => (
          <li key={j.name} className="flex items-start gap-2 text-sm" data-job={j.name}>
            {j.locked ? (
              <span className="rounded-full bg-line px-2 py-0.5 text-xs font-bold" title={j.locked}>Always On</span>
            ) : (
              <Segmented on={!v.off.includes(j.name)} onChange={(x) => setV({ ...v, off: x ? v.off.filter((n) => n !== j.name) : [...v.off, j.name] })} ariaLabel={j.name} />
            )}
            <span>
              {j.name}
              {j.locked && <span className="block text-xs text-muted">Locked: {j.locked}</span>}
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Weekly Backup Day</span>
          <select className="input" value={v.backupWeekday} onChange={(e) => setV({ ...v, backupWeekday: e.target.value })}>
            {weekdays.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">Sent with the daily run at 9:00 AM UTC (4:00 or 5:00 AM New York). The time is set by the free hosting plan. On Shabbos or Yom Tov it waits for the next open day.</span>
        </label>
        <label className="block">
          <span className="label">Keep Deleted Voicemails (Days)</span>
          <input className="input" inputMode="numeric" value={v.voicemailKeepDays} onChange={(e) => setV({ ...v, voicemailKeepDays: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">30 to start (7 to 365). After that they are erased for good.</span>
        </label>
        <label className="block">
          <span className="label">Full Jobs Every (Hours)</span>
          <select className="input" value={v.fullHours ?? "3"} onChange={(e) => setV({ ...v, fullHours: e.target.value })} aria-label="Full jobs every (hours)">
            {["1", "2", "3", "4", "6", "8", "12", "24"].map((h) => <option key={h} value={h}>{h === "3" ? "3 (today)" : h}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">Release ended holds, the Sola sweep, the voicemail safety net, held promotional texts and more. A run that was missed is caught up at the next 5-minute call. Fewer hours wake the free database more often.</span>
        </label>
        <label className="block">
          <span className="label">Email When a Job Fails</span>
          <input className="input" value={v.emails} placeholder="Your email" onChange={(e) => setV({ ...v, emails: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Up to 5 addresses, separated by commas. Blank: your own email.</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveJobSettingsAction(v))} data-save-jobs>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoJobSettingsAction(), true)} data-undo-jobs>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
