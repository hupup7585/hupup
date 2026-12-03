import { cutAtWord } from "@/lib/meta-description";
import { notFound } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import type { Metadata } from "next";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { categoryPagesOn, categorySeo, landingCategories } from "@/lib/category-pages";
import { itemPagesOn, landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { priceLine } from "@/lib/price-display";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";

async function find(slug: string) {
  const s = (await getSettings()) as Record<string, unknown>;
  if (!categoryPagesOn(s)) return null;
  const cat = (await landingCategories()).find((c) => c.slug === slug) ?? null;
  return cat ? { s, cat } : null;
}

/** New plan P1-7: each category page has its own title and description. */
export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const f = await find((await params).category);
  if (!f) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  const seo = categorySeo(f.s, f.cat);
  return { title: brandTitle(titleCase(seo.title), f.s as Record<string, unknown>), description: cutAtWord(seo.description) || null, alternates: { canonical: `/categories/${f.cat.slug}` } };
}

/** One category's page (Website: category pages, off by default). */
export default async function CategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const f = await find((await params).category);
  if (!f) notFound();
  const { s, cat } = f;
  const c = await getSiteContent();
  // Main proof 3 (extraCategoriesOn, Off = today): an item also listed under its extra categories (src/lib/extra-categories.ts)
  const { listedUnder } = await import("@/lib/extra-categories");
  const items = (await landingItems()).filter((i) => (i.categoryId ?? null) === cat.id || (i.categoryId == null && i.category === cat.name) || listedUnder(s as unknown as Record<string, unknown>, { id: i.id, name: i.name }, cat.name)); // by id: two categories with one name never mix
  const links = itemPagesOn(s);
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-12 sm:px-6" data-category-page={cat.slug}>
        <h1 className="text-4xl font-extrabold">
          {cat.emoji && <span aria-hidden="true" className="mr-2">{cat.emoji}</span>}
          {titleCase(cat.name)}
        </h1>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cat.imageUrl && <img src={cat.imageUrl} alt={cat.name} className="mt-8 aspect-[16/7] w-full rounded-2xl object-cover" />}
        {cat.description.trim() && <p className="mt-6 text-lg leading-relaxed">{cat.description}</p>}
        {items.length > 0 && (
        <ul className="mt-8 grid gap-6 sm:grid-cols-2" data-category-items>
          {items.map((i) => {
            const price = priceLine(s, i.priceCents);
            return (
              <li key={i.id} className="rounded-2xl border border-hu-deep/10 bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {i.imageUrl && <img src={i.imageUrl} alt={i.name} className="mb-3 aspect-[4/3] w-full rounded-xl object-cover" />}
                <h2 className="text-lg font-bold">{links ? <a href={`/rentals/${i.slug}`} className="underline">{titleCase(i.name)}</a> : titleCase(i.name)}</h2>
                {price !== null && <p className="font-semibold">{price}</p>}
              </li>
            );
          })}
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
