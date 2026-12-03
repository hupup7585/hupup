import Link from "next/link";
import { jobHealth, type JobHealth } from "@/lib/job-health";
import { inboxWhen } from "@/lib/inbox-format";

/** O-03 (deep check, Dec 2, 2026): Dashboard card with each scheduled job's last run (switch dashboardJobHealth, off by default). */
export default async function JobHealthCard() {
  let rows: JobHealth[] = [];
  try {
    rows = await jobHealth();
  } catch {
    return null;
  }
  const bad = rows.filter((r) => r.ok === false || r.stale).length;
  return (
    <div className={`card mb-5 p-5 ${bad ? "border-2 border-[#C83A2F]" : ""}`} data-job-health>
      <div className="mb-2 flex items-center justify-between">
        <Link href="/admin/status" className="text-lg font-bold text-navy hover:underline">Scheduled Jobs{bad ? ` (${bad} to Check)` : ""}</Link>
        <span className="text-xs text-muted">Last 7 days</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No job has run in the last 7 days.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={r.name} data-job={r.name}>
              <b>{r.name}</b> · {r.ok === false ? "Failed" : r.ok === null ? "Running or stopped" : "Worked"}
              {r.stale ? " · Not run for over 6 hours" : ""} · <span className="text-muted">{inboxWhen(r.at)}</span>
              {r.ok === false && r.error ? <span className="block text-xs text-[#8A1C14]">{r.error.slice(0, 200)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
