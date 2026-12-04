import { notFound } from "next/navigation";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { landingItems, itemPagesOn } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { priceLine } from "@/lib/price-display";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";
// Ideas list Website #2 (sitePackagesPageOn, Off)
export const metadata = { title: "Party Packages · Hup Up Attractions", description: null, robots: { index: false, follow: true } };

const money = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

/** Ideas list Website #2: ready packages and the build-your-own price. Nothing is booked here. Off: not found. */
export default async function PackagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const W = await import("@/lib/web-ideas-3");
  const w = W.packageWords(s);
  const loyal = (await import("@/lib/web-ideas-4")).loyalWords(s); // #12 (siteLoyaltyOn + siteLoyaltyLineOn, Off)
  if (!w) notFound();
  const items = await landingItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const { db } = await import("@/lib/db");
  const contents = (await (await import("@/lib/packages")).packagesInEffect(db)) ?? new Map();
  const ready = [...contents].map(([id, inside]) => ({ p: byId.get(id), inside: [...inside].map(([cid, n]) => ({ i: byId.get(cid), n })).filter((x) => x.i) })).filter((x) => x.p);
  const showPrices = priceLine(s, 100) !== null;
  const builder = W.builderOn(s);
  const raw = (await searchParams).i;
  const picked = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String);
  const chosen = items.filter((i) => picked.includes(i.slug) && !contents.has(i.id));
  const total = chosen.reduce((a, i) => a + i.priceCents, 0);
  const deal = W.bundlePrice(total, chosen.length, W.parseBundleRules(s.siteBundleRules));
  const quoteOn = W.quoteWords(s) !== null;
  const pages = itemPagesOn(s as never);
  const c = await getSiteContent();
  const ask = (slugs: string[]) => (quoteOn ? <a href={`/quote?${slugs.map((x) => `i=${encodeURIComponent(x)}`).join("&")}`} className="inline-block rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(w.ask)}</a> : <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(w.call)}</a>);
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-12 sm:px-6" data-packages>
        <h1 className="text-4xl font-extrabold">{titleCase(w.heading)}</h1>
        <p className="mt-4 text-lg">{w.intro}</p>
        {loyal && <p className="mt-2" data-loyalty-line>{loyal.line}</p>}
        {ready.length > 0 && (
          <ul className="mt-8 grid gap-4 sm:grid-cols-2" data-ready-packages>
            {ready.map(({ p, inside }) => (
              <li key={p!.id} className="rounded-2xl border border-hu-deep/10 bg-white p-5">
                <h2 className="text-2xl font-extrabold">{pages ? <a className="underline" href={`/rentals/${p!.slug}`}>{titleCase(p!.name)}</a> : titleCase(p!.name)}</h2>
                {showPrices && <p className="mt-1 font-bold">{priceLine(s, p!.priceCents)}</p>}
                <p className="mt-3 text-sm font-bold">{titleCase(w.contents)}</p>
                <ul className="mt-1 list-disc pl-6">{inside.map((x) => <li key={x.i!.id}>{x.n > 1 ? `${x.n} × ` : ""}{x.i!.name}</li>)}</ul>
                <p className="mt-4">{ask([p!.slug])}</p>
              </li>
            ))}
          </ul>
        )}
        {builder && (
          <section className="mt-10 rounded-2xl border border-hu-deep/10 bg-white p-5" data-bundle-builder>
            <h2 className="text-2xl font-extrabold">{titleCase(w.builder)}</h2>
            <form method="get" className="mt-4">
              <fieldset>
                <legend className="font-bold">{titleCase(w.pick)}</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {items.filter((i) => !contents.has(i.id)).map((i) => (
                    <label key={i.slug} className="flex items-center gap-2"><input type="checkbox" name="i" value={i.slug} defaultChecked={picked.includes(i.slug)} /> {i.name}</label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" className="mt-4 rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(w.show)}</button>
            </form>
            {chosen.length > 0 && (
              <div className="mt-6" role="status" data-bundle-result>
                {showPrices ? (
                  <dl className="grid grid-cols-2 gap-2">
                    <dt>{titleCase(w.total)}</dt><dd className="text-right">{money(total)}</dd>
                    {deal.off > 0 && (<><dt>{titleCase(w.save)}</dt><dd className="text-right">{money(deal.off)}</dd></>)}
                    <dt className="font-extrabold">{titleCase(w.price)}</dt><dd className="text-right font-extrabold" data-bundle-price>{money(deal.price)}</dd>
                  </dl>
                ) : null}
                <p className="mt-4">{ask(chosen.map((i) => i.slug))}</p>
              </div>
            )}
            <p className="mt-4 text-sm opacity-80">{w.note}</p>
          </section>
        )}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
