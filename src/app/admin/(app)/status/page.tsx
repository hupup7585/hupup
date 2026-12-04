import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { blockers, scanForTestData } from "@/lib/system-status";
import { recentJobRuns } from "@/lib/jobs";
import { dualDateTime } from "@/lib/dual-date";
import JobsForm from "./JobsForm";
import { rerunJobAction } from "./rerun-actions";
import { RERUNNABLE } from "@/lib/job-rerun";
import { jobBase } from "@/lib/job-settings";
import { getSettings as statusSettings } from "@/lib/settings";
import ReprocessButton from "./ReprocessButton";
import { JOB_LIST, WEEKDAY_NAMES, backupDay, jobsOff, voicemailKeepDays } from "@/lib/job-settings";

export const dynamic = "force-dynamic";
const money = (c: number) => "$" + (c / 100).toFixed(2);
export const metadata = { title: "System status | Hup Up Attractions" };

/** Owner only (Abraham EE): what runs for real, what's waiting on an outside step, and any test data in this database. */
export default async function StatusPage({ searchParams }: { searchParams?: Promise<{ sola?: string; approved30?: string }> }) {
  await requireOwner("/admin/status");
  const sp = (await searchParams) ?? {};
  // Abraham, Nov 29, 2026, 7:12 PM: approved Sola sales not on their order, last 14 days (read only, on request)
  let solaList: Awaited<ReturnType<typeof import("@/lib/sola-sweep").unrecordedSolaSales>> | null = null;
  let solaError: string | null = null;
  const oldSalesButton = (await (await import("@/lib/sola-sweep")).oldSalesMode()) === "button"; // PA-14 (c)
  const RecordOldSaleButton = (await import("./RecordOldSaleButton")).default;
  if (sp.sola === "1") {
    try {
      solaList = await (await import("@/lib/sola-sweep")).unrecordedSolaSales();
    } catch (e) {
      solaError = (e as Error).message;
    }
  }
  const { recentWebhookHits } = await import("@/lib/sola-webhook-log");
  // O18: "Run Again" on a failed job (switch jobRerunButtons, off = today)
  const rerunOn = ((await statusSettings()) as unknown as Record<string, unknown>).jobRerunButtons === true;
  const [list, found, jobs, hits] = await Promise.all([blockers(), scanForTestData(), recentJobRuns(30).catch(() => []), recentWebhookHits(25).catch(() => [])]);
  // Payments deep check Dec 2 item 20: the Sola health tile, only while the health check is switched on
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const healthOn = st.solaHealthCheck === true;
  const health = healthOn ? await (await import("@/lib/payments-daily")).readState().catch(() => null) : null;
  const solaDown = healthOn && (st.solaHealthDown === true || Boolean(health?.healthDownSince));
  return (
    <div className="w-full" data-status>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">System Status</h1>
      <p className="mb-5 text-muted">Everything that runs for real, and what&rsquo;s still waiting on an outside step. Nothing on this page changes any data unless you press one of its buttons.</p>
      {healthOn && (
        <section className={`card mb-5 p-5 ${solaDown ? "border-2 border-[#C83A2F]" : ""}`} data-sola-health>
          <h2 className="mb-1 text-lg font-bold">Sola Health Check</h2>
          {solaDown ? (
            <p className="text-sm font-semibold text-[#C83A2F]">Sola is not answering since {new Date(health?.healthDownSince ?? Date.now()).toLocaleString("en-US", { timeZone: "America/New_York" })} ({health?.healthFails ?? 0} failed checks in a row).</p>
          ) : (
            <p className="text-sm font-semibold text-[#13895C]">Sola answers{health?.healthLastAt ? ` (last check ${new Date(health.healthLastAt).toLocaleString("en-US", { timeZone: "America/New_York" })})` : " (no check yet)"}.</p>
          )}
        </section>
      )}
      <section className="card mb-5 p-5" data-backup>
        <h2 className="mb-1 text-lg font-bold">Backups</h2>
        <p className="mb-3 text-sm text-muted">
          A full copy of the business data: orders, customers, payments, the books, calls, voicemail records, emails and settings. Keys, passwords and sign-in codes are never in it. Once a week (the day is chosen under Jobs) a copy is emailed to you; you can also download one now.
        </p>
        <a href="/api/admin/backup" className="btn-dark">Download a Backup Now</a>
        {st.excelBackupOn === true && <a href="/api/admin/backup/excel" className="btn-ghost" data-excel-backup>{st.excelBackupVia === "email" ? "Email All Data as Excel" : "Download All Data as Excel"}</a>}
        {await (async () => {
          // O-15 / O-16: the backup options (All Settings > Backups)
          const o = await (await import("@/lib/backup-store")).backupOptions().catch(() => null);
          if (!o) return null;
          return (
            <div className="mt-3 space-y-1 text-sm" data-backup-options>
              {!o.filesOn && <p className="font-semibold text-[#b3261e]" data-backup-files-off>Files are not backed up: receipts, certificates, catalog files, pictures and inbox attachments are left out. Turn on &quot;back up the files too&quot; in All Settings &gt; Backups.</p>}
              <p className="text-muted">Kept: {o.keepWeeks ? `in storage, the last ${o.keepWeeks} weeks` : "by email only"} · Locked with a password: {o.lockOn ? (process.env.BACKUP_PASSWORD && process.env.BACKUP_PASSWORD.length >= 12 ? "yes" : "on, but BACKUP_PASSWORD is not set (no backup goes out)") : "no"}</p>
            </div>
          );
        })()}
      </section>
      {await (async () => {
        // OT-11: storage clean-up, dry run only (nothing is deleted from this page)
        const sc = await import("@/lib/storage-cleanup");
        const ss = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
        const photoDays = Number(ss.storageOldPhotoDays) || 30;
        const rawDays = Number(ss.storageRawCopyDays) || 90;
        const photos = await sc.oldPhotoList(photoDays).catch(() => []);
        const raw = await sc.rawCopyList(rawDays).catch(() => ({ count: 0, bytes: 0 }));
        return (
          <section className="card mb-5 p-5" id="storage" data-storage-cleanup>
            <h2 className="mb-1 text-lg font-bold">Storage</h2>
            <p className="mb-2 text-sm text-muted">What a clean-up could remove. This is a list only: nothing is deleted, and deleting waits for the Owner&rsquo;s OK.</p>
            <ul className="space-y-1 text-sm">
              <li data-old-photos>Old catalog photos (replaced more than {photoDays} days ago and not used anywhere): <b>{photos.length}</b>{photos.length ? <span className="block text-xs text-muted">{photos.slice(0, 20).map((p) => p.url.replace("/api/catalog-photo/", "")).join(", ")}{photos.length > 20 ? ` and ${photos.length - 20} more` : ""}</span> : null}</li>
              <li data-raw-copies>Raw copies of info@ emails older than {rawDays} days (the filed copy stays): <b>{raw.count}</b>, {(raw.bytes / 1_048_576).toFixed(1)} MB. These are still read for the Reply-To address.</li>
            </ul>
          </section>
        );
      })()}
      {await (async () => {
        // Move to Admin's option rules (Dec 3, 2026): is the older where, when and who list empty? Read-only.
        const left = (await import("@/lib/setting-scope")).oldScopesLeft((await statusSettings()) as unknown as Record<string, unknown>);
        return (
          <section className="card mb-5 p-5" data-old-scopes>
            <h2 className="mb-1 text-lg font-bold">Older Where, When and Who List</h2>
            {left.length === 0 ? (
              <p className="text-sm text-muted" data-old-scopes-empty>Empty. Every rule is in Option Rules now; the older list can be removed.</p>
            ) : (
              <>
                <p className="mb-2 text-sm text-muted">Still used for these switches. Add each one in Option Rules, then clear the older list in All Settings.</p>
                <ul className="space-y-1 text-sm">{left.map((x) => <li key={x.key}><b>{x.label}</b> <span className="text-muted">{JSON.stringify(x.scope)}</span></li>)}</ul>
              </>
            )}
          </section>
        );
      })()}
      {await (async () => {
        // O28: how much old data there is (a count only; retentionReviewYears 0 = off, the default)
        const years = Number(((await statusSettings()) as unknown as Record<string, unknown>).retentionReviewYears) || 0;
        if (years <= 0) return null;
        const rows = await (await import("@/lib/retention-review")).retentionReview(years).catch(() => []);
        return (
          <section className="card mb-5 p-5" data-retention-review>
            <h2 className="mb-1 text-lg font-bold">Old Data</h2>
            <p className="mb-2 text-sm text-muted">How much is older than {years} year{years === 1 ? "" : "s"}. A count only: nothing is deleted.</p>
            <ul className="space-y-1 text-sm">{rows.map((r) => <li key={r.label}>{r.label}: <b>{r.older}</b></li>)}</ul>
          </section>
        );
      })()}
      {await (async () => {
        // O21: which services are connected, from key names only (switch connectionsPanelOn, off = today)
        if (((await statusSettings()) as unknown as Record<string, unknown>).connectionsPanelOn !== true) return null;
        const list = (await import("@/lib/connections")).connections();
        return (
          <section className="card mb-5 p-5" data-connections>
            <h2 className="mb-1 text-lg font-bold">Connections</h2>
            <p className="mb-3 text-sm text-muted">Which outside services have their keys in Vercel. Only whether each key is set is shown, never a key.</p>
            <table className="w-full text-sm">
              <thead><tr><th className="th">Service</th><th className="th">Used For</th><th className="th">Keys Set</th></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.service}>
                    <td className="td font-semibold">{c.service}</td>
                    <td className="td">{c.use}</td>
                    <td className={`td ${c.set === c.keys.length ? "text-[#13895C]" : c.set === 0 ? "text-muted" : "text-[#C83A2F]"}`}>{c.set} of {c.keys.length}{c.set < c.keys.length ? ` (missing: ${c.keys.filter((k) => !process.env[k]?.trim()).join(", ")})` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })()}
      {await (async () => {
        // O22: how full the free database is, and the largest tables (switch usageDisplayOn, off = today)
        if (((await statusSettings()) as unknown as Record<string, unknown>).usageDisplayOn !== true) return null;
        const { databaseBytes } = await import("@/lib/inbox");
        const u = await import("@/lib/usage-display");
        const [used, tables] = await Promise.all([databaseBytes(), u.largestTables(10).catch(() => [])]);
        const line = u.usageLine(used);
        return (
          <section className="card mb-5 p-5" data-usage>
            <h2 className="mb-1 text-lg font-bold">Database Size</h2>
            <p className={`mb-3 text-sm ${line.warn ? "font-semibold text-[#C83A2F]" : "text-muted"}`}>{line.mb} MB used of the free plan&rsquo;s 1 GB ({line.pct}%). New email attachments stop at 800 MB so bookings always have room.</p>
            <table className="w-full text-sm">
              <thead><tr><th className="th">Table</th><th className="th">Size</th><th className="th">Rows (About)</th></tr></thead>
              <tbody>
                {tables.map((t) => (
                  <tr key={t.table}><td className="td">{t.table}</td><td className="td">{(t.bytes / 1_048_576).toFixed(1)} MB</td><td className="td">{t.rows.toLocaleString("en-US")}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })()}
      {await (async () => {
        // O46: the email domain's SPF, DKIM and DMARC (switch emailDnsCheckOn, off = today)
        if (((await statusSettings()) as unknown as Record<string, unknown>).emailDnsCheckOn !== true) return null;
        const { checkEmailDns, emailDomain } = await import("@/lib/email-dns");
        const checks = await checkEmailDns().catch(() => []);
        return (
          <section className="card mb-5 p-5" data-email-dns>
            <h2 className="mb-1 text-lg font-bold">Email Domain Check ({emailDomain()})</h2>
            <ul className="space-y-1 text-sm">
              {checks.map((c) => (
                <li key={c.name} className="flex items-start gap-2">
                  {c.ok ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#13895C]" aria-hidden /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#C83A2F]" aria-hidden />}
                  <span><b>{c.name}:</b> {c.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}
      {await (async () => {
        // O47: Resend's delivery problems (bounced, marked as spam, delayed, failed) in the last 30 days
        const ee = await import("@/lib/email-events");
        const rows = await ee.recentProblems().catch(() => []);
        const skipOn = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).emailSkipBadAddresses === true;
        const { clearEmailAddressAction } = await import("./email-actions");
        const words: Record<string, string> = { "email.bounced": "Bounced", "email.complained": "Marked as spam", "email.delivery_delayed": "Delayed", "email.failed": "Failed" };
        return (
          <section className="card mb-5 p-5" id="email-problems" data-email-problems>
            <h2 className="mb-1 text-lg font-bold">Email Delivery Problems (Last 30 Days)</h2>
            <p className="mb-2 text-sm text-muted">
              From Resend&rsquo;s delivery notices. {skipOn ? "Addresses that bounced or marked us as spam are skipped until you clear them (sign-in codes always go)." : "Emails still go to every address (the switch \u201cskip addresses that bounced\u201d is off)."}
              {process.env.RESEND_WEBHOOK_SECRET ? "" : " Not set up yet: Resend\u2019s notices need RESEND_WEBHOOK_SECRET (free)."}
            </p>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li key={r.id} data-email-problem>
                    <b>{words[r.type] ?? r.type}</b> · {r.email} · <span className="text-muted">{r.at.toLocaleString("en-US", { timeZone: "America/New_York" })}</span>
                    {r.subject ? <span className="block text-xs text-muted">{r.subject}</span> : null}
                    {r.detail ? <span className="block text-xs text-muted">{r.detail}</span> : null}
                    {r.type === "email.bounced" || r.type === "email.complained" ? (
                      <form action={clearEmailAddressAction} className="inline">
                        <input type="hidden" name="email" value={r.email} />
                        <button className="text-xs text-navy underline" type="submit">Clear This Address</button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}
      {await (async () => {
        // CR-B144: slow database queries, only while slowQueryWatchOn is on
        const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
        if (st.slowQueryWatchOn !== true) return null;
        const sq = await import("@/lib/slow-queries");
        const ms = sq.slowMsOf(st.slowQueryMs);
        const rows = await sq.slowQueries(ms);
        return (
          <section className="card mb-5 p-5" id="slow-queries" data-slow-queries>
            <h2 className="mb-1 text-lg font-bold">Slow Database Queries</h2>
            <p className="mb-2 text-sm text-muted">Queries taking {ms} ms or more on average, slowest first.</p>
            {rows === null ? (
              <p className="text-sm">The database statistics are not turned on yet. In the Neon SQL editor, run: <code>{sq.SLOW_ENABLE_SQL}</code> (free).</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r, i) => (
                  <li key={i} data-slow-query>
                    <b>{r.meanMs} ms</b> average · {r.calls} times · <code className="break-all text-xs">{r.query}</code>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}
      {await (async () => {
        // WF-34 / CR-B143: work that gave up after its retries, only while deadLetterListOn is on
        const on = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).deadLetterListOn === true;
        if (!on) return null;
        const d = await (await import("@/lib/dead-letters")).deadLetters();
        const { retryDeadEmailAction } = await import("./email-actions");
        const when = (x: Date) => x.toLocaleString("en-US", { timeZone: "America/New_York" });
        return (
          <section className="card mb-5 p-5" id="gave-up" data-dead-letters>
            <h2 className="mb-1 text-lg font-bold">Gave Up</h2>
            <p className="mb-2 text-sm text-muted">Background work that failed every retry. Nothing here was deleted.</p>
            {!d.emails.length && !d.texts.length && !d.jobs.length && <p className="text-sm text-muted">Nothing gave up.</p>}
            {d.emails.length > 0 && (
              <ul className="mb-2 space-y-1 text-sm">
                {d.emails.map((x) => (
                  <li key={`e${x.id}`} data-dead-email={x.id}>
                    <b>Email</b> to {x.to} · {x.subject} · <span className="text-muted">{when(x.at)} · {x.error ?? "no reason given"}</span>
                    <form action={retryDeadEmailAction} className="inline">
                      <input type="hidden" name="id" value={x.id} />
                      <button className="ml-2 text-xs text-navy underline" type="submit">Try Again</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            {d.texts.length > 0 && (
              <ul className="mb-2 space-y-1 text-sm">
                {d.texts.map((x) => (
                  <li key={`t${x.id}`} data-dead-text={x.id}>
                    <b>Text</b> to {x.to ?? "unknown"} ({x.event ?? "typed"}) · <span className="text-muted">{when(x.at)} · {x.error ?? "not delivered"}</span> · <a href="/admin/messages" className="text-navy underline">Messages</a>
                  </li>
                ))}
              </ul>
            )}
            {d.jobs.length > 0 && (
              <ul className="space-y-1 text-sm">
                {d.jobs.map((x) => (
                  <li key={`j${x.name}`} data-dead-job>
                    <b>Job</b> {x.name} · <span className="text-muted">{when(x.at)} · {x.error ?? "failed"}</span> · <a href="#jobs" className="text-navy underline">Run Again</a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}
      {await (async () => {
        // plan O48: opens and clicks, only while the switch emailReadReceiptsOn is on
        const rows = await (await import("@/lib/email-events")).recentOpens().catch(() => []);
        const on = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).emailReadReceiptsOn === true;
        if (!on) return null;
        return (
          <section className="card mb-5 p-5" id="email-opens" data-email-opens>
            <h2 className="mb-1 text-lg font-bold">Emails Opened (Last 30 Days)</h2>
            <p className="mb-2 text-sm text-muted">From Resend&rsquo;s notices (open and click tracking also has to be on in Resend). Some email apps hide opens, so a missing line does not mean it was not read.</p>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li key={r.id} data-email-open>
                    <b>{r.type === "email.clicked" ? "Link clicked" : "Opened"}</b> · {r.email} · <span className="text-muted">{r.at.toLocaleString("en-US", { timeZone: "America/New_York" })}</span>
                    {r.subject ? <span className="block text-xs text-muted">{r.subject}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}
      {await (async () => {
        // O-21: problems the code hit in the last 7 days (kept 60 days), in plain words
        const rows = await (await import("@/lib/error-log")).recentProblems(7).catch(() => []);
        return (
          <section className="card mb-5 p-5" id="problems" data-problems>
            <h2 className="mb-1 text-lg font-bold">Problems in the Last 7 Days</h2>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">None. Problems are kept here for 60 days; the daily summary by email is an Owner alert (off until turned on).</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((p) => (
                  <li key={p.id} data-problem>
                    <b>{p.where}</b>{p.orderId ? <> · <Link className="text-navy underline" href={`/admin/orders/${p.orderId}`}>Order</Link></> : null} · <span className="text-muted">{p.at.toLocaleString("en-US", { timeZone: "America/New_York" })}</span>
                    <span className="block text-xs text-muted">{p.message.slice(0, 300)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}
      {await (async () => {
        const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
        return (
          <section className="card mb-5 p-5" id="jobs" data-job-settings>
            <h2 className="mb-1 text-lg font-bold">Jobs</h2>
            <p className="mb-3 text-sm text-muted">Turn a job off, choose the backup day, how long deleted voicemails are kept, and who is emailed when a job fails. Jobs that protect money or bookings always run.</p>
            <JobsForm jobs={JOB_LIST} weekdays={WEEKDAY_NAMES} initial={{ off: jobsOff(st), backupWeekday: backupDay(st), voicemailKeepDays: String(voicemailKeepDays(st)), emails: String(st.jobFailureEmails ?? ""), fullHours: String(st.fullJobsEveryHours ?? "3") }} />
          </section>
        );
      })()}
      <section className="card mb-5 p-5" data-job-runs>
        <h2 className="mb-1 text-lg font-bold">Timed Jobs</h2>
        {await (async () => {
          // new plan CR-3.2-4 (jobGuardOn, Off): jobs Stopped after repeated failures; Run Again starts them again
          const st = (await statusSettings()) as unknown as Record<string, unknown>;
          const stopped = await (await import("@/lib/job-guard")).stoppedJobs(st).catch(() => [] as string[]);
          if (!stopped.length) return null;
          return (
            <div className="mb-3 rounded-lg border-2 border-[#C83A2F] p-3 text-sm" data-jobs-stopped>
              <p className="font-semibold">Stopped After Repeated Failures</p>
              <p className="text-muted">These jobs are skipped until they are run again by hand and work.{rerunOn ? "" : " Turn on Run Again buttons in All Settings to run them."}</p>
              <ul className="mt-1 list-disc pl-5">
                {stopped.map((b) => (
                  <li key={b}>
                    {b}
                    {rerunOn && b in RERUNNABLE && (
                      <form action={rerunJobAction} className="ml-2 inline" data-rerun-stopped>
                        <input type="hidden" name="job" value={b} />
                        <button className="btn-ghost text-xs">Run Again</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}
        <p className="mb-3 text-sm text-muted">Each job runs every 3 hours (some also run while the system is in use, and the address re-checks and held texts run when they are due). If one fails, it tries again up to 3 times, and you are emailed if it still fails.</p>
        {jobs.length === 0 ? (
          <p className="text-sm text-muted">No runs yet. The first run is within 3 hours.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">Job</th><th className="th">When</th><th className="th">Result</th><th className="th">Tries</th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="td">{j.name}</td>
                  <td className="td">{dualDateTime(j.startedAt)}</td>
                  <td className={`td font-semibold ${j.ok ? "text-[#13895C]" : j.ok === false ? "text-[#C83A2F]" : "text-muted"}`}>
                    {j.ok ? "Done" : j.ok === false ? `Failed: ${j.error ?? ""}` : "Running"}
                    {rerunOn && j.ok === false && jobBase(j.name) in RERUNNABLE && (
                      <form action={rerunJobAction} className="mt-1" data-rerun-job>
                        <input type="hidden" name="job" value={j.name} />
                        <button className="btn-ghost text-xs">Run Again</button>
                      </form>
                    )}
                  </td>
                  <td className="td">{j.attempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {await (async () => {
        // Deep check Dec 2, items 26, 27, 28 and 31: phone line health (read only; each check is off until switched on)
        const ph = await import("@/lib/phone-health");
        const tiles = await ph.phoneHealthTiles().catch(() => []);
        const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
        const rows = ph.readLog(st).slice(-50).reverse();
        const color = { green: "text-[#13895C]", red: "text-[#C83A2F]", off: "text-muted", unknown: "text-[#A87800]" } as const;
        const word = { green: "Good", red: "Needs Attention", off: "Off", unknown: "Unknown" } as const;
        return (
          <section className="card mb-5 p-5" data-phone-health data-settings="ttsHealthLast ivrProblemLog">
            <h2 className="mb-1 text-lg font-bold">Phone Line Health</h2>
            <p className="mb-3 text-sm text-muted">Read only. The checks are switched on in All settings, under System.</p>
            <ul className="divide-y divide-line">
              {tiles.map((t) => (
                <li key={t.title} className="py-2" data-health={t.state}>
                  <div className="font-bold">{t.title}: <span className={color[t.state]}>{word[t.state]}</span></div>
                  <div className="text-sm text-muted">{t.detail}</div>
                </li>
              ))}
            </ul>
            <h3 className="mb-1 mt-4 font-bold">Slow or Failed Phone Steps</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">None kept. Steps are kept only when the slow step seconds or the error list is switched on.</p>
            ) : (
              <table className="w-full text-sm" data-phone-problems>
                <thead><tr><th className="th">When</th><th className="th">Step</th><th className="th">Seconds</th><th className="th">Error</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.at}-${i}`}>
                      <td className="td">{dualDateTime(new Date(r.at))}</td>
                      <td className="td">{r.action}</td>
                      <td className="td">{(r.ms / 1000).toFixed(1)}</td>
                      <td className="td">{r.error ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })()}
      <section className="card mb-5 p-5" data-sola-unrecorded>
        <h2 className="mb-1 text-lg font-bold">Sola Sales Not on Their Order (Last 14 Days)</h2>
        <p className="mb-3 text-sm text-muted">Reads Sola&rsquo;s own list of approved card sales and shows each one for one of our orders that is not recorded on that order. Nothing is changed here: check each one, then record it on the order with Record payment, Card (Sola), and its Sola reference number. From Nov 29, 2026, 7:15 PM on, the system records such sales by itself (Orders list, Dashboard, the hourly job and the card page); orders 1094 and 1097 are recorded by hand.</p>
        <a href="?sola=1" className="btn-dark">Check Sola Now</a>
        {solaError && <p className="mt-3 text-sm font-semibold text-[#C83A2F]">Sola&rsquo;s list could not be read: {solaError}</p>}
        {solaList && (solaList.length === 0 ? (
          <p className="mt-3 text-sm font-semibold text-[#13895C]">Every approved Sola sale of the last 14 days is recorded on its order.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Order</th><th className="th">Sola Approved</th><th className="th">Amount</th><th className="th">Sola Ref</th><th className="th">Order Now</th><th className="th">Note</th></tr></thead>
              <tbody>
                {solaList.map((u) => (
                  <tr key={u.refNum} data-sola-unrecorded-row={u.orderNumber}>
                    <td className="td"><Link href={`/admin/orders/${u.orderNumber}`} className="font-bold underline">Order Number {u.orderNumber}</Link></td>
                    <td className="td whitespace-nowrap">{dualDateTime(u.at)}</td>
                    <td className="td">{money(u.cents)}</td>
                    <td className="td font-mono text-xs">{u.refNum}</td>
                    <td className="td">{u.status ? `${u.status.replace(/_/g, " ").toLowerCase()}, paid ${money(u.paidCents ?? 0)} of ${money(u.totalCents ?? 0)}` : "order not found"}</td>
                    <td className="td">{u.handRecorded ? "Being recorded by hand (Hark)" : u.givenBack ? "Refunded or voided in Sola, so not recorded as paid" : u.auto ? "Will be recorded by itself" : "Check with Abraham, then record it"}{oldSalesButton && !u.auto && !u.handRecorded && !u.givenBack && u.status && <RecordOldSaleButton orderId={u.orderId} orderNumber={u.orderNumber} refNum={u.refNum} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
      {await (async () => {
        // Sola auto-match Fix 3 (Abraham, Dec 3, 2026): read-only, on request. Orders of the last 30 days not paid in full
        // that have an approved Sola sale for their invoice; nothing is recorded from this list until Abraham says so
        const am = await import("@/lib/sola-automatch");
        let rows: Awaited<ReturnType<typeof am.approvedSalesOnUnpaidOrders>> | null = null;
        let err: string | null = null;
        if (sp.approved30 === "1") rows = await am.approvedSalesOnUnpaidOrders(30).catch((e: Error) => ((err = e.message), null));
        const cleared = await am.staleBannersCleared().catch(() => null);
        return (
          <section className="card mb-5 p-5" data-sola-approved-unpaid>
            <h2 className="mb-1 text-lg font-bold">Approved Sola Sales on Orders Not Paid in Full (Last 30 Days)</h2>
            <p className="mb-3 text-sm text-muted">Read only. Each order of the last 30 days that is not paid in full but has an approved Sola sale for its invoice. Nothing is recorded from this list.</p>
            <a href="?approved30=1" className="btn-dark">Check Sola Now</a>
            {cleared !== null && <p className="mt-3 text-sm" data-banners-cleared>Card Approved banners cleared on orders paid in full: {cleared}</p>}
            {err && <p className="mt-3 text-sm font-semibold text-[#C83A2F]">Sola&rsquo;s list could not be read: {err}</p>}
            {rows && (rows.length === 0 ? (
              <p className="mt-3 text-sm font-semibold text-[#13895C]">None: every order with an approved Sola sale in the last 30 days is paid in full.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Order</th><th className="th">Customer</th><th className="th">Amount</th><th className="th">Sola Ref</th><th className="th">Sola Approved</th><th className="th">Order Now</th></tr></thead>
                  <tbody>
                    {rows.map((u) => (
                      <tr key={u.refNum} data-approved-unpaid-row={u.orderNumber}>
                        <td className="td"><Link href={`/admin/orders/${u.orderNumber}`} className="font-bold underline">Order Number {u.orderNumber}</Link></td>
                        <td className="td">{u.customer ?? ""}</td>
                        <td className="td">{money(u.cents)}</td>
                        <td className="td font-mono text-xs">{u.refNum}</td>
                        <td className="td whitespace-nowrap">{dualDateTime(u.at)}</td>
                        <td className="td">{`${u.status.replace(/_/g, " ").toLowerCase()}, paid ${money(u.paidCents)} of ${money(u.totalCents ?? 0)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
        );
      })()}
      {/* Hark for Abraham, Nov 30, 2026, 10:21 PM: approved Sola sales recorded on their order by the payment check */}
      {await (async () => {
        const rec = await (await import("@/lib/sola-sweep")).recordedFromSola();
        const st = (x: string | null) => (x ? x.replace(/_/g, " ").toLowerCase() : "not known");
        return (
          <section className="card mb-5 p-5" data-sola-recorded>
            <h2 className="mb-1 text-lg font-bold">Sola Sales Recorded by the Payment Check (Last 14 Days)</h2>
            <p className="mb-3 text-sm text-muted">Approved Sola card sales that reached their order through Sola&rsquo;s own report (not Sola&rsquo;s notice), with the order&rsquo;s status before and after. Nothing was charged, voided or refunded.</p>
            {rec.length === 0 ? (
              <p className="text-sm text-muted">None.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr><th className="th">Order</th><th className="th">Customer</th><th className="th">Amount</th><th className="th">Sola Ref #</th><th className="th">Status Before</th><th className="th">Status After</th><th className="th">Recorded</th></tr></thead>
                  <tbody>
                    {rec.map((r) => (
                      <tr key={`${r.refNum}-${r.at.toISOString()}`} data-sola-recorded-row={r.orderNumber}>
                        <td className="td"><Link href={`/admin/orders/${r.orderNumber}`} className="font-bold underline">Order number {r.orderNumber}</Link></td>
                        <td className="td">{r.customer ?? ""}</td>
                        <td className="td">{money(r.cents)}</td>
                        <td className="td font-mono text-xs">{r.refNum}</td>
                        <td className="td">{st(r.beforeStatus)}</td>
                        <td className="td">{st(r.afterStatus)}</td>
                        <td className="td whitespace-nowrap">{dualDateTime(r.at)} ({r.source})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}
      {/* Order 1094 (Nov 29, 2026): Sola keeps no delivery log, so every notice that reaches us is listed here */}
      <section className="card mb-5 p-5" data-sola-hits>
        <h2 className="mb-1 text-lg font-bold">Sola Payment Notices</h2>
        <p className="mb-3 text-sm text-muted">Every notice Sola sent to this website, newest first: the order, Sola&rsquo;s reference, what Sola said and what we did with it. A refused one says why. Card numbers are never kept.</p>
        {hits.length === 0 ? (
          <p className="text-sm text-muted">No notices yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">When</th><th className="th">Order</th><th className="th">Sola Ref</th><th className="th">Sola Said</th><th className="th">Amount</th><th className="th">We Did</th></tr></thead>
              <tbody>
                {hits.map((x, i) => (
                  <tr key={i} data-sola-hit={x.status}>
                    <td className="td whitespace-nowrap">{dualDateTime(x.at)}</td>
                    <td className="td">{x.invoice ?? "none"}</td>
                    <td className="td font-mono text-xs">{x.ref ?? "none"}</td>
                    <td className="td">{[x.command, x.result].filter(Boolean).join(", ") || "-"}</td>
                    <td className="td">{x.amount ? `$${x.amount}` : "-"}</td>
                    <td className={`td font-semibold ${x.status >= 200 && x.status < 300 ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{x.status >= 200 && x.status < 300 ? x.answer : `Refused (${x.status}): ${x.reason ?? x.answer}`}{x.status >= 500 && x.id ? <ReprocessButton id={x.id} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card mb-5 p-5">
        <h2 className="mb-3 text-lg font-bold">Features</h2>
        <ul className="divide-y divide-line">
          {list.map((b) => (
            <li key={b.key} className="flex items-start gap-3 py-3" data-feature={b.key} data-active={b.active ? "1" : "0"}>
              {b.active ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#13895C]" aria-label="Active" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#A87800]" aria-label="Not active yet" />}
              <div className="min-w-0">
                <div className="font-bold">
                  <Link href={b.where} className="hover:underline">{b.area}</Link>
                </div>
                <div className="text-sm text-muted">{b.active ? "Active." : <><b>Not active yet:</b> {b.reason}</>}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="card p-5" data-test-data>
        <h2 className="mb-1 text-lg font-bold">Test Data Check</h2>
        <p className="mb-3 text-sm text-muted">
          Looks for simulated data in this database: 555-01xx phone numbers, example.com emails, and call ids that didn&rsquo;t come from Twilio. Nothing is deleted; anything found waits for Abraham&rsquo;s OK.
        </p>
        {found.length === 0 ? (
          <p className="flex items-center gap-2 font-semibold text-[#13895C]"><CircleCheck className="h-5 w-5" aria-hidden /> No test data found.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {found.map((f, i) => (
              <li key={i}>
                <b>{f.label}</b> <span className="text-muted">({f.table}, {f.ids.length})</span>: <span className="break-all font-mono text-xs">{f.ids.join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
