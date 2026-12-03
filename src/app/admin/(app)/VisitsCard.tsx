import { titleCase } from "@/lib/title-case";
import { VISIT_KINDS, visitTotals, visitsOn, type VisitKind } from "@/lib/site-visits";

/** Deep check W-09: the website's daily totals (no personal data), only while "Count website visits" is on. */
export default async function VisitsCard({ days, periodLabel }: { days: number; periodLabel: string }) {
  if (!(await visitsOn())) return null;
  let t: Record<VisitKind, number>;
  try {
    t = await visitTotals(days);
  } catch {
    return null;
  }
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
    </div>
  );
}
