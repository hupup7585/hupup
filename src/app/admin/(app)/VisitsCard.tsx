import { titleCase } from "@/lib/title-case";
import { VISIT_KINDS, visitTotals, visitsOn, type VisitKind } from "@/lib/site-visits";

/** Deep check W-09: the website's daily totals (no personal data), only while "Count website visits" is on. */
export default async function VisitsCard({ days, periodLabel }: { days: number; periodLabel: string }) {
  if (!(await visitsOn())) return null;
  let t: Record<VisitKind, number>;
  let detail: { pages: [string, number][]; clicks: [string, number][] } | null = null;
  try {
    t = await visitTotals(days);
    // Coverage A492/A383 (switch siteVisitDetailOn, Off): the page map and the top taps
    const { getSettings } = await import("@/lib/settings");
    if ((await import("@/lib/site-visit-detail")).visitDetailOn((await getSettings()) as unknown as Record<string, unknown>)) detail = await (await import("@/lib/site-visits")).visitDetailTotals(days);
  } catch {
    return null;
  }
  const most = Math.max(1, ...(detail?.pages.map(([, n]) => n) ?? [1]));
  return (
    <div className="card mb-5 p-5" data-visits-card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">Website Visits</h2>
        <span className="text-xs text-muted">{periodLabel}</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(Object.keys(VISIT_KINDS) as VisitKind[]).map((k) => (
          <div key={k} className="rounded-xl bg-bg p-3">
            <dt className="text-sm text-muted">{titleCase(VISIT_KINDS[k])}</dt>
            <dd className="text-2xl font-black" data-visits={k}>{t[k].toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
      {detail && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2" data-visit-detail>
          <div>
            <h3 className="mb-2 font-bold">Page Map</h3>
            {detail.pages.length === 0 ? <p className="text-sm text-muted">No page views counted yet.</p> : (
              <ul className="space-y-1 text-sm" data-visit-pages>
                {detail.pages.map(([p, n]) => (
                  <li key={p} className="relative overflow-hidden rounded bg-bg px-2 py-1">
                    <span aria-hidden className="absolute inset-y-0 left-0 bg-amber-200" style={{ width: `${Math.round((n / most) * 100)}%` }} />
                    <span className="relative flex justify-between gap-2"><span className="truncate">{p}</span><span className="font-bold">{n.toLocaleString("en-US")}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 font-bold">Top Taps</h3>
            {detail.clicks.length === 0 ? <p className="text-sm text-muted">No taps counted yet.</p> : (
              <ul className="space-y-1 text-sm" data-visit-clicks>
                {detail.clicks.map(([c, n]) => (
                  <li key={c} className="flex justify-between gap-2 rounded bg-bg px-2 py-1"><span className="truncate">{c}</span><span className="font-bold">{n.toLocaleString("en-US")}</span></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
