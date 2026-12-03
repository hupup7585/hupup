import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { loadPromptOverrides } from "@/lib/ivr/prompts";
import { COMBINED_APPROVAL_OPTIONS, COMBINED_STATUS_LABEL, combinedApprovalOf, combinedBatch, combinedReadiness, type CombinedStatus } from "@/lib/combined-ready";
import { getSettings } from "@/lib/settings";
import { screenLabel } from "@/lib/ivr/screens";

export const metadata = { title: "Combined Recordings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const ORDER: CombinedStatus[] = ["out-of-date", "ready", "missing", "in-use"];

/**
 * New plan 3C item 8 (Dec 2, 2026), Owner only, read-only: every combined recording slot, whether it can be made now
 * from the approved line recordings, what is missing, and which are in use or out of date. Hark makes and uploads a
 * combined recording only after Abraham's y; nothing on this page changes the phone line.
 */
export default async function CombinedRecordingsPage() {
  await requireOwner("/admin/phone/screens/combined");
  const rows = combinedReadiness(await loadPromptOverrides().catch(() => ({})));
  const count = (s: CombinedStatus) => rows.filter((r) => r.status === s).length;
  // MN-01: how Abraham approves uploads (All settings, combinedUploadApproval); this page only lists, it never uploads
  const approval = combinedApprovalOf((await getSettings().catch(() => null))?.combinedUploadApproval);
  const batch = approval === "batch" ? combinedBatch(rows, screenLabel) : [];
  return (
    <div className="w-full" data-combined-page>
      <p className="mb-2 text-sm"><Link className="text-navy underline" href="/admin/phone/screens">All Phone Screens</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">Combined Recordings</h1>
      <p className="mb-5 mt-1 text-muted">
        One recording for a menu&rsquo;s fixed lines. It is made by joining the approved recordings of those lines, uploaded only after Abraham says yes, and plays only while it still matches the lines. Until then the separate lines play, as today.
      </p>
      <div className="card mb-4 p-4 text-sm" data-combined-approval={approval}>
        <div className="font-bold">How Uploads Are Approved</div>
        <ul className="mt-1">
          {COMBINED_APPROVAL_OPTIONS.map((o) => (
            <li key={o.value} data-approval-option={o.value} data-approval-locked={o.locked ? "yes" : undefined} className={o.locked ? "text-muted" : undefined}>
              {o.value === approval ? <b>{o.label} (Chosen)</b> : o.label}
              {o.locked ? <span className="ml-1 text-xs font-semibold">{o.lockedLabel}</span> : null}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">Changed in <Link className="text-navy underline" href={{ pathname: "/admin/config", query: { q: "combinedUploadApproval" } }}>All Settings</Link>. Nothing on this page uploads a file.</p>
        {approval === "batch" ? (
          <div className="mt-3" data-combined-batch>
            <div className="font-bold">Batch for One Y ({batch.length})</div>
            {batch.length ? (
              <table className="mt-1 w-full text-left text-xs">
                <thead><tr><th>File Name</th><th>Screen</th></tr></thead>
                <tbody>{batch.map((b) => <tr key={b.id} data-batch-file={b.fileName}><td>{b.fileName}</td><td>{b.screen}</td></tr>)}</tbody>
              </table>
            ) : <p className="text-muted">No combined recording is ready to make right now.</p>}
          </div>
        ) : null}
      </div>
      <p className="mb-4 text-sm" data-combined-counts>
        {ORDER.map((s) => <span key={s} className="mr-3"><b>{count(s)}</b> {COMBINED_STATUS_LABEL[s]}</span>)}
      </p>
      <ul className="grid gap-3 md:grid-cols-2">
        {[...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).map((r) => (
          <li key={r.id} className="card p-4 text-sm" data-combined-row={r.id} data-combined-status={r.status}>
            <div className="font-bold">{r.slot}</div>
            <div className="mb-1 text-xs font-semibold text-muted">{COMBINED_STATUS_LABEL[r.status]}</div>
            <ol className="ml-5 list-decimal">
              {r.lines.map((l) => <li key={l.key}>{l.label} <span className="text-muted">({l.key})</span>{l.recorded ? "" : <b className="text-[#C83A2F]"> no recording yet</b>}</li>)}
            </ol>
            <Link className="mt-1 inline-block text-navy underline" href={{ pathname: "/admin/phone/prompts", query: { q: r.slot } }}>Open in Hotline Prompts</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
