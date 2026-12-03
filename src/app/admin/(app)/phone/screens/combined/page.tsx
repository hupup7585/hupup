import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { loadPromptOverrides } from "@/lib/ivr/prompts";
import { COMBINED_STATUS_LABEL, combinedReadiness, type CombinedStatus } from "@/lib/combined-ready";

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
  return (
    <div className="w-full" data-combined-page>
      <p className="mb-2 text-sm"><Link className="text-navy underline" href="/admin/phone/screens">All Phone Screens</Link></p>
      <h1 className="text-2xl font-black sm:text-3xl">Combined Recordings</h1>
      <p className="mb-5 mt-1 text-muted">
        One recording for a menu&rsquo;s fixed lines. It is made by joining the approved recordings of those lines, uploaded only after Abraham says yes, and plays only while it still matches the lines. Until then the separate lines play, as today.
      </p>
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
