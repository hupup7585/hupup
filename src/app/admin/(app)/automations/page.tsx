import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { automations } from "@/lib/automations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automations · Hup Up Attractions" };

/** CR-B33 / CR-B148 (Dec 3, 2026): every scheduled automation and how it is doing. Owner only; automationListOn (Off). */
export default async function AutomationsPage() {
  await requireOwner("/admin/automations");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.automationListOn === true;
  const list = on ? await automations(st) : [];
  const when = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York" }) : "not in the last 7 days");
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-1 text-2xl font-bold">Automations</h1>
      <p className="mb-4 text-muted">Every scheduled job: when it runs, whether it is on, and how it did in the last 7 days. Turn a job on or off in <Link href="/admin/status#jobs" className="underline">System Status, Jobs</Link>; message triggers are in <Link href="/admin/message-triggers" className="underline">Messages and Triggers</Link>.</p>
      {!on ? (
        <div className="card p-4" data-automations-off>The automations list is Off. The Owner can turn it on in Settings (System).</div>
      ) : (
        <div className="card divide-y divide-line" data-automations>
          {list.map((a) => (
            <div key={a.name} className="px-4 py-3 text-sm" data-automation>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <b>{a.name}</b>
                <span className={a.on ? "font-semibold" : "font-semibold text-coral-dark"}>{a.on ? "On" : "Off"}{a.locked ? " (always on)" : ""}</span>
              </div>
              <p className="text-muted">Runs {a.schedule}. Last run: {when(a.lastRun)}{a.lastOk === false ? " (failed)" : ""}. Last 7 days: {a.runs} runs, {a.failures} failed, {a.retries} extra tries. Failures are emailed to {a.tellOnFailure}.</p>
              {a.lastError && <p className="text-xs text-coral-dark">Last error: {a.lastError.slice(0, 200)}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
