import { notFound } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import { cutAtWord } from "@/lib/meta-description";
import type { Metadata } from "next";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { siteWordsFrom } from "@/lib/site-words";
import { landingTowns, townDescription, townPagesOn, townTitle } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";

async function find(slug: string) {
  const s = (await getSettings()) as Record<string, unknown>;
  if (!townPagesOn(s)) return null;
  const town = landingTowns(siteWordsFrom(s as never).area, (await import("@/lib/decided-alternatives")).unsupportedAreas(s as Record<string, unknown>)).find((t) => t.slug === slug) ?? null;
  return town ? { s, town } : null;
}

/** Deep check W-08: each town page has its own title and description (Admin templates). */
export async function generateMetadata({ params }: { params: Promise<{ town: string }> }): Promise<Metadata> {
  const f = await find((await params).town);
  if (!f) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return { title: brandTitle(titleCase(townTitle(f.s, f.town.name)), f.s as Record<string, unknown>), description: cutAtWord(townDescription(f.s, f.town.name)), alternates: { canonical: `/areas/${f.town.slug}` } };
}

/** One served town's page (Website: town pages, Off by default). The hidden town is never a page (seo-landing). */
export default async function TownPage({ params }: { params: Promise<{ town: string }> }) {
  const f = await find((await params).town);
  if (!f) notFound();
  const { s, town } = f;
  const c = await getSiteContent();
  // audit Dec 3: each category link goes to its own page (pages on), else Our Rentals (while shown), else is left out
  const cp = await import("@/lib/category-pages");
  const pages = cp.categoryPagesOn(s as Record<string, unknown>) ? await cp.landingCategories() : null;
  const links = c.categories.flatMap((k) => {
    const href = cp.categoryHref(k, pages, c.rentalsOn ?? true);
    return href ? [{ k, href }] : [];
  });
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-town-page={town.slug}>
        <h1 className="text-4xl font-extrabold">{titleCase(townTitle(s, town.name))}</h1>
        <p className="mt-6 text-lg leading-relaxed">{townDescription(s, town.name)}</p>
        {links.length > 0 && (
        <ul className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {links.map(({ k, href }) => (
            <li key={k.id}>
              <a href={href} className="font-bold underline decoration-hu-yellow decoration-[3px] underline-offset-4">{titleCase(k.name)}</a>
            </li>
          ))}
        </ul>
        )}
        <p className="mt-8">
          <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90">{titleCase(c.words.labels.callCard)}</a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
