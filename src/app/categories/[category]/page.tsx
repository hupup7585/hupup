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
export default async function CategoryPage({ params, searchParams }: { params: Promise<{ category: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const f = await find((await params).category);
  if (!f) notFound();
  const { s, cat } = f;
  const c = await getSiteContent();
  // Main proof 3 (extraCategoriesOn, Off = today): an item also listed under its extra categories (src/lib/extra-categories.ts)
  const { listedUnder } = await import("@/lib/extra-categories");
  const all = (await landingItems()).filter((i) => (i.categoryId ?? null) === cat.id || (i.categoryId == null && i.category === cat.name) || listedUnder(s as unknown as Record<string, unknown>, { id: i.id, name: i.name }, cat.name)); // by id: two categories with one name never mix
  const links = itemPagesOn(s);
  const hover = (s as Record<string, unknown>).siteHoverPreviewOn === true; // coverage A686 (Off): the description on hover or focus
  // Coverage A191 (switch siteSubCategoriesOn, Off): links to sub-categories, and back to the parent
  const family = (await import("@/lib/site-groups")).categoryFamily(s as Record<string, unknown>, cat, await landingCategories());
  // New plan (future phase as a switch): search, sort, list or grid, badges and featured; Off = today's plain list
  const ct = await import("@/lib/catalog-tools");
  const tools = ct.catalogTools(s as Record<string, unknown>);
  const sp = (await searchParams) ?? {};
  const pricesShown = all.some((i) => priceLine(s, i.priceCents) !== null);
  const q = tools ? ct.cleanQuery(sp.q) : "";
  const sort = tools ? ct.parseSort(sp.sort, pricesShown) : "order";
  const view = tools ? ct.parseView(sp.view) : "grid";
  const badges = tools ? ct.parseBadges((s as Record<string, unknown>).siteItemBadges) : undefined;
  const browse = await import("@/lib/site-browse"); // coverage A690 filters and A683 booked up (switches, Off)
  const filters = browse.itemFilters(s as Record<string, unknown>);
  const tagList = filters ? browse.tagsFor(all, filters) : [];
  const picked = browse.applyFilter(all, filters, sp.f);
  const so = browse.soldOut(s as Record<string, unknown>);
  const items = tools ? ct.applyCatalogTools(picked.items, { q, sort, badges }) : picked.items;
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-4xl px-4 py-12 sm:px-6" data-category-page={cat.slug}>
        <h1 className="text-4xl font-extrabold">
          {cat.emoji && <span aria-hidden="true" className="mr-2">{cat.emoji}</span>}
          {titleCase(cat.name)}
        </h1>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cat.imageUrl && <img src={cat.imageUrl} alt={cat.name} className="mt-8 aspect-[16/7] w-full rounded-2xl object-cover" />}
        {cat.description.trim() && <p className="mt-6 text-lg leading-relaxed">{cat.description}</p>}
        {family.parent && (
          <p className="mt-4" data-category-parent>
            <a href={`/categories/${family.parent.slug}`} className="font-semibold underline">
              <span aria-hidden="true">← </span>
              {titleCase(family.parent.name)}
            </a>
          </p>
        )}
        {family.children.length > 0 && (
          <ul className="mt-6 flex flex-wrap gap-3" data-category-children aria-label={titleCase(cat.name)}>
            {family.children.map((k) => (
              <li key={k.slug}>
                <a href={`/categories/${k.slug}`} className="inline-block rounded-full border-2 border-hu-deep px-4 py-2 font-bold hover:bg-hu-tint">{titleCase(k.name)}</a>
              </li>
            ))}
          </ul>
        )}
        {filters && tagList.length > 0 && (
          <ul className="mt-8 flex flex-wrap gap-2" data-item-filters aria-label={titleCase(cat.name)}>
            {[[filters.all, ""] as const, ...tagList.map((t) => [t, t] as const)].map(([label, t]) => {
              const cur = (picked.tag ?? "") === t;
              return (
                <li key={t || "*"}>
                  <a href={browse.filterHref(t, tools ? { q, sort, view } : {})} aria-current={cur ? "true" : undefined} className={cur ? "inline-block rounded-full bg-hu-deep px-4 py-1.5 font-bold text-white" : "inline-block rounded-full border-2 border-hu-deep px-4 py-1.5 font-bold hover:bg-hu-tint"}>{titleCase(label)}</a>
                </li>
              );
            })}
          </ul>
        )}
        {tools && all.length > 0 && (
          <form method="get" className="mt-8 flex flex-wrap items-end gap-3" data-catalog-tools role="search">
            {picked.tag && <input type="hidden" name="f" value={picked.tag} />}
            <label className="flex flex-col text-sm font-bold">
              {titleCase(tools.search)}
              <input type="search" name="q" defaultValue={q} maxLength={60} className="mt-1 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal" />
            </label>
            <label className="flex flex-col text-sm font-bold">
              {titleCase(tools.sort)}
              <select name="sort" defaultValue={sort} className="mt-1 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal">
                <option value="order">{titleCase(tools.sortOrder)}</option>
                <option value="name">{titleCase(tools.sortName)}</option>
                {pricesShown && <option value="price">{titleCase(tools.sortPrice)}</option>}
              </select>
            </label>
            <label className="flex flex-col text-sm font-bold">
              {titleCase(tools.view)}
              <select name="view" defaultValue={view} className="mt-1 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal">
                <option value="grid">{titleCase(tools.grid)}</option>
                <option value="list">{titleCase(tools.list)}</option>
              </select>
            </label>
            <button type="submit" className="rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(tools.searchButton)}</button>
          </form>
        )}
        {tools && all.length > 0 && items.length === 0 && <p className="mt-6" data-catalog-none>{tools.none}</p>}
        {items.length > 0 && (
        <ul className={view === "list" ? "mt-8 grid gap-4" : "mt-8 grid gap-6 sm:grid-cols-2"} data-category-items data-view={tools ? view : undefined}>
          {items.map((i, n) => {
            const price = priceLine(s, i.priceCents);
            return (
              <li key={i.id} className={hover || so ? "group relative rounded-2xl border border-hu-deep/10 bg-white p-4" : "rounded-2xl border border-hu-deep/10 bg-white p-4"} tabIndex={hover && !links && i.description.trim() ? 0 : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {i.imageUrl && <img src={i.imageUrl} alt={i.name} loading={n < 2 ? undefined : "lazy"} className="mb-3 aspect-[4/3] w-full rounded-xl object-cover" />}
                {browse.isSoldOut(so, i.name) && <p data-sold-out className="absolute left-6 top-6 rounded-full bg-hu-deep px-3 py-1 text-sm font-bold text-white">{titleCase(so!.label)}</p>}
                <h2 className="text-lg font-bold">{links ? <a href={`/rentals/${i.slug}`} className="underline">{titleCase(i.name)}</a> : titleCase(i.name)}</h2>
                {(() => {
                  const b = badges?.get(i.name.toLowerCase());
                  const words = b?.badge || (b?.featured ? tools?.featured : "");
                  return words ? <p className="mt-1 inline-block rounded-full bg-hu-yellow px-3 py-0.5 text-sm font-bold" data-item-badge>{titleCase(words)}</p> : null;
                })()}
                {price !== null && <p className="font-semibold">{price}</p>}
                {hover && i.description.trim() && (
                  <p data-hover-preview className="pointer-events-none absolute inset-x-2 bottom-2 hidden rounded-xl bg-hu-deep/95 p-3 text-sm text-white group-hover:block group-focus-within:block">{i.description}</p>
                )}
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
