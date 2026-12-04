import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { itemPagesOn, landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { firstParams } from "@/lib/filter-params";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";
// Ideas list Website #4 (siteSpaceFitOn, Off)
export const metadata = { title: "Will It Fit? · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

/** Ideas list Website #4: the visitor's yard size; the items whose space fits. Off: not found, as today. */
export default async function SpaceCheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas");
  const w = W.spaceWords(s);
  if (!w) notFound();
  const { l, wd } = firstParams(await searchParams);
  const yard = l !== undefined || wd !== undefined ? W.yardOf(l, wd) : null;
  const clear = W.clearanceFt(s);
  const sizes = W.parseItemSpace(s.siteItemSpace);
  const items = (await landingItems()).filter((i) => sizes.has(i.name.trim().toLowerCase()));
  const fitting = yard ? items.filter((i) => W.fits(sizes.get(i.name.trim().toLowerCase())!, yard, clear)) : [];
  const pages = itemPagesOn(s as never);
  const c = await getSiteContent();
  const field = "mt-1 w-28 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal";
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-space-check>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        <p className="mt-4 text-lg">{w.intro}</p>
        <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
          <label className="flex flex-col font-bold">{titleCase(w.length)}<input name="l" inputMode="decimal" required defaultValue={l ?? ""} className={field} /></label>
          <label className="flex flex-col font-bold">{titleCase(w.width)}<input name="wd" inputMode="decimal" required defaultValue={wd ?? ""} className={field} /></label>
          <button type="submit" className="rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(w.button)}</button>
        </form>
        {yard && (
          <section className="mt-8" role="status" data-space-result={fitting.length}>
            {fitting.length ? (
              <>
                <p className="font-bold">{w.fits}</p>
                <ul className="mt-3 list-disc pl-6">
                  {fitting.map((i) => (
                    <li key={i.slug}>{pages ? <a className="underline" href={`/rentals/${i.slug}`}>{titleCase(i.name)}</a> : titleCase(i.name)}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="font-bold">{w.none}</p>
            )}
          </section>
        )}
        <p className="mt-6 text-sm opacity-80">{w.note.replace("{clear}", String(clear))}</p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
