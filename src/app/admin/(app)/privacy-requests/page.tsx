import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { KINDS, listPrivacyRequests } from "@/lib/privacy-requests";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { addPrivacyRequestAction, donePrivacyRequestAction } from "./actions";

/** O29 (Phase 1): the privacy request log, Owner only, while privacyRequestLogOn is on (off by default). */
export default async function PrivacyRequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireOwner("/admin/privacy-requests");
  const sp = await searchParams;
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  const s = await getSettings();
  const on = s.privacyRequestLogOn === true;
  const dueDays = Math.max(1, Number(s.privacyRequestDueDays) || 45);
  const list = on ? await listPrivacyRequests(dueDays) : [];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return (
    <div className="w-full" data-privacy-requests>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Privacy Requests</h1>
      <p className="mb-5 text-muted">A log of requests for a copy of someone&rsquo;s details, a correction, removal, or no more messages. The log never changes or deletes anything; the work itself is done by hand. Each request is due {dueDays} days after it came in.</p>
      {ok && <p className="card mb-4 p-3 text-sm font-semibold text-[#1E6B3A]">{ok}</p>}
      {err && <p className="card mb-4 p-3 text-sm font-semibold text-[#B3261E]">{err}</p>}
      {!on ? (
        <p className="card p-5 text-sm text-muted">
          The privacy request log is off. Turn it on in <Link className="text-navy underline" href={{ pathname: "/admin/config", query: { q: "privacyRequestLogOn" } }}>All Settings</Link>.
        </p>
      ) : (
        <>
          <form action={addPrivacyRequestAction} className="card mb-5 grid gap-3 p-5 text-sm sm:grid-cols-2">
            <h2 className="text-lg font-bold sm:col-span-2">Log a Request</h2>
            <label className="block">Name<input name="name" required maxLength={120} className="input mt-1" /></label>
            <label className="block">Phone or Email<input name="contact" required maxLength={160} className="input mt-1" /></label>
            <label className="block">What They Asked For
              <select name="kind" className="input mt-1">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label className="block">Came In On<input type="date" name="receivedOn" required defaultValue={today} className="input mt-1" /></label>
            <label className="block sm:col-span-2">Note<input name="note" maxLength={500} className="input mt-1" /></label>
            <div className="sm:col-span-2"><SubmitButton>Log Request</SubmitButton></div>
          </form>
          <section className="card p-5">
            <h2 className="mb-3 text-lg font-bold">Requests</h2>
            {list.length === 0 ? (
              <p className="text-sm text-muted">No requests logged yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr><th className="th">Request</th><th className="th">Person</th><th className="th">Asked For</th><th className="th">Came In</th><th className="th">Due</th><th className="th">Done</th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} data-privacy-request={r.id}>
                      <td className="td font-semibold">{r.id}</td>
                      <td className="td">{r.name}<span className="block text-muted">{r.contact}</span>{r.note && <span className="block text-muted">{r.note}</span>}</td>
                      <td className="td">{KINDS[r.kind] ?? r.kind}</td>
                      <td className="td">{r.receivedOn}</td>
                      <td className="td">{r.dueOn}{r.overdue && <span className="ml-1 rounded-full bg-[#FDECEA] px-2 text-xs font-bold text-[#B3261E]">Overdue</span>}</td>
                      <td className="td">
                        {r.doneAt ? (
                          <span>{r.doneAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}{r.doneNote && <span className="block text-muted">{r.doneNote}</span>}</span>
                        ) : (
                          <form action={donePrivacyRequestAction} className="flex flex-wrap gap-2">
                            <input type="hidden" name="id" value={r.id} />
                            <input name="note" maxLength={500} placeholder="What was done" aria-label={`What was done for ${r.id}`} className="input w-auto" />
                            <SubmitButton>Mark Done</SubmitButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
