import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { itemPagesOn, landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { priceLine } from "@/lib/price-display";
import { itemDetailRows } from "@/lib/item-details";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";
// Ideas list Website #3 (siteCompareOn, Off): not indexed (a page of picks, not content)
export const metadata = { title: "Compare Rentals · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

/** Ideas list Website #3: up to 4 items side by side. Off (or item pages off): not found, as today. */
export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas");
  const w = W.compareWords(s);
  if (!w || !itemPagesOn(s as never)) notFound();
  const items = await landingItems();
  const picks = W.comparePicks((await searchParams).i, items.map((i) => i.slug), W.compareMax(s));
  const chosen = picks.map((p) => items.find((i) => i.slug === p)!);
  const showSize = s.siteItemPageSizeOn === true;
  const rows = chosen.map((i) => ({ i, price: priceLine(s, i.priceCents), details: itemDetailRows(s, i.name) }));
  const labels = [...new Map(rows.flatMap((r) => r.details.map((d) => [d.field, d.label] as const))).entries()];
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-5xl px-4 py-12 sm:px-6" data-compare>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
          {Array.from({ length: W.compareMax(s) }, (_, k) => (
            <label key={k} className="flex flex-col text-sm font-bold">
              {k === 0 ? titleCase(w.pick) : <span className="sr-only">{titleCase(w.pick)}</span>}
              <select name="i" defaultValue={picks[k] ?? ""} className="mt-1 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal">
                <option value="">—</option>
                {items.map((i) => <option key={i.slug} value={i.slug}>{i.name}</option>)}
              </select>
            </label>
          ))}
          <button type="submit" className="rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(w.button)}</button>
        </form>
        {rows.length > 0 && (
          <div className="mt-8 overflow-x-auto">
            <table className="w-full min-w-[32rem] table-fixed border-collapse text-left" data-compare-table>
              <thead>
                <tr>
                  <td className="w-32" />
                  {rows.map((r) => (
                    <th key={r.i.slug} scope="col" className="p-2 align-top">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {r.i.imageUrl && <img src={r.i.imageUrl} alt={r.i.name} loading="lazy" className="mb-2 aspect-[4/3] w-full rounded-xl object-cover" />}
                      <a className="font-extrabold underline" href={`/rentals/${r.i.slug}`}>{titleCase(r.i.name)}</a>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.some((r) => r.price) && (
                  <tr className="border-t border-hu-deep/10">
                    <th scope="row" className="p-2 text-sm">{titleCase(w.price)}</th>
                    {rows.map((r) => <td key={r.i.slug} className="p-2">{r.price ?? ""}</td>)}
                  </tr>
                )}
                {showSize && (
                  <tr className="border-t border-hu-deep/10">
                    <th scope="row" className="p-2 text-sm">{titleCase(w.size)}</th>
                    {rows.map((r) => <td key={r.i.slug} className="p-2">{r.i.dimensions}</td>)}
                  </tr>
                )}
                {labels.map(([field, label]) => (
                  <tr key={field} className="border-t border-hu-deep/10">
                    <th scope="row" className="p-2 text-sm">{titleCase(label)}</th>
                    {rows.map((r) => <td key={r.i.slug} className="p-2">{r.details.find((d) => d.field === field)?.text ?? ""}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
