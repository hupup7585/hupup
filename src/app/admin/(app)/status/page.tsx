import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { blockers, scanForTestData } from "@/lib/system-status";
import { recentJobRuns } from "@/lib/jobs";
import { dualDateTime } from "@/lib/dual-date";
import JobsForm from "./JobsForm";
import ReprocessButton from "./ReprocessButton";
import { JOB_LIST, WEEKDAY_NAMES, backupDay, jobsOff, voicemailKeepDays } from "@/lib/job-settings";

export const dynamic = "force-dynamic";
const money = (c: number) => "$" + (c / 100).toFixed(2);
export const metadata = { title: "System status | Hup Up Attractions" };

/** Owner only (Abraham EE): what runs for real, what's waiting on an outside step, and any test data in this database. */
export default async function StatusPage({ searchParams }: { searchParams?: Promise<{ sola?: string }> }) {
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
      </section>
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
                  <td className={`td font-semibold ${j.ok ? "text-[#13895C]" : j.ok === false ? "text-[#C83A2F]" : "text-muted"}`}>{j.ok ? "Done" : j.ok === false ? `Failed: ${j.error ?? ""}` : "Running"}</td>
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
