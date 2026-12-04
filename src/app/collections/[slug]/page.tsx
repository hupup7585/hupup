import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { cutAtWord } from "@/lib/meta-description";
import { brandTitle } from "@/lib/title-style";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { collectionItems, collectionsShown } from "@/lib/site-groups";
import { itemPagesOn, landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { priceLine } from "@/lib/price-display";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";

async function find(slug: string) {
  const s = (await getSettings()) as Record<string, unknown>;
  const col = collectionsShown(s).find((c) => c.slug === slug);
  if (!col) return null;
  const items = collectionItems(col, await landingItems());
  return items.length ? { s, col, items } : null;
}

/** Coverage A194: a collection page has its own title (the Owner's collection name). */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const f = await find((await params).slug);
  if (!f) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  // audit Dec 4: the Owner's own description, or none (never the home page's, so every page's description is its own)
  return { title: brandTitle(titleCase(f.col.name), f.s), description: cutAtWord(f.col.description) || null, alternates: { canonical: `/collections/${f.col.slug}` } };
}

/** Coverage A194 (switch siteCollectionsOn, Off): the Owner's curated group of rentals. */
export default async function CollectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const f = await find((await params).slug);
  if (!f) notFound();
  const { s, col, items } = f;
  const c = await getSiteContent();
  const links = itemPagesOn(s);
  const browse = await import("@/lib/site-browse"); // coverage A683 (switch siteSoldOutOn, Off): the same booked up badge as category pages
  const so = browse.soldOut(s);
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-12 sm:px-6" data-collection-page={col.slug}>
        <h1 className="text-4xl font-extrabold">{titleCase(col.name)}</h1>
        <ul className="mt-8 grid gap-6 sm:grid-cols-2" data-collection-items>
          {items.map((i, n) => {
            const price = priceLine(s, i.priceCents);
            return (
              <li key={i.id} className="relative rounded-2xl border border-hu-deep/10 bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {i.imageUrl && <img src={i.imageUrl} alt={i.name} loading={n < 2 ? undefined : "lazy"} className="mb-3 aspect-[4/3] w-full rounded-xl object-cover" />}
                {browse.isSoldOut(so, i.name) && <p data-sold-out className="absolute left-6 top-6 rounded-full bg-hu-deep px-3 py-1 text-sm font-bold text-white">{titleCase(so!.label)}</p>}
                <h2 className="text-lg font-bold">{links ? <a href={`/rentals/${i.slug}`} className="underline">{titleCase(i.name)}</a> : titleCase(i.name)}</h2>
                {price !== null && <p className="font-semibold">{price}</p>}
              </li>
            );
          })}
        </ul>
        <p className="mt-8">
          <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90">{titleCase(c.words.labels.callCard)}</a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
