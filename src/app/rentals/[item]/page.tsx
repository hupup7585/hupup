import { cutAtWord } from "@/lib/meta-description";
import { notFound } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import type { Metadata } from "next";
import { getSiteContent } from "@/lib/site-content";
import { getSettings } from "@/lib/settings";
import { itemDescription, itemPagesOn, itemTitle, landingItems } from "@/lib/seo-landing";
import { titleCase } from "@/lib/title-case";
import { priceLine } from "@/lib/price-display";
import { itemDetailRows } from "@/lib/item-details";
import { itemVideo } from "@/lib/site-videos";
import { reviewsForItem } from "@/lib/site-reviews";
import { Star } from "lucide-react";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import ItemIdeas, { itemIdeasData } from "@/components/site/ItemIdeas";

export const dynamic = "force-dynamic";

async function find(slug: string) {
  const s = (await getSettings()) as Record<string, unknown>;
  if (!itemPagesOn(s)) return null;
  const item = (await landingItems()).find((i) => i.slug === slug) ?? null;
  return item ? { s, item } : null;
}

/** Deep check W-08: each item page has its own title and description (Admin templates). */
export async function generateMetadata({ params }: { params: Promise<{ item: string }> }): Promise<Metadata> {
  const f = await find((await params).item);
  if (!f) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return { title: brandTitle(titleCase(itemTitle(f.s, f.item.name)), f.s as Record<string, unknown>), description: cutAtWord(itemDescription(f.s, f.item.name)), alternates: { canonical: `/rentals/${f.item.slug}` } };
}

/** One catalog item's page (Website: item pages, Off by default). */
export default async function ItemPage({ params, searchParams }: { params: Promise<{ item: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const f = await find((await params).item);
  if (!f) notFound();
  const { s, item } = f;
  const c = await getSiteContent();
  const price = priceLine(s as Record<string, unknown>, item.priceCents); // new plan P1-9 (today: as the prices switch)
  const size = s.siteItemPageSizeOn === true;
  const details = itemDetailRows(s as Record<string, unknown>, item.name);
  const video = itemVideo(s as Record<string, unknown>, item.name); // coverage A218 (switch siteItemVideosOn, Off)
  const { soldOut, isSoldOut: isSoldOutFn } = await import("@/lib/site-browse");
  const soldOutNow = soldOut(s as Record<string, unknown>);
  // Coverage A692 (conflict switch siteItemQuantityOn, Off): how many the business owns, never availability
  const iq = await import("@/lib/item-quantity");
  const qLabel = iq.quantityLabel(s as Record<string, unknown>);
  const owned = qLabel ? await iq.ownedCount(item.id) : null;
  // New plan difference 3 (switch siteAvailabilityInfoOn, Off): "likely free / likely booked" for a date, never a number
  const av = await import("@/lib/availability-info");
  const avail = av.availabilityInfo(s as Record<string, unknown>);
  const asked = avail ? ((await searchParams) ?? {}).date : undefined;
  const day = avail && asked !== undefined ? av.availDate(asked) : null;
  const answer = avail && day ? await av.availabilityFor(item.id, day) : null;
  // New plan WF-26: equipment details the Owner marked public (both switches on); internal ones never reach this page
  const equip = await (await import("@/lib/equipment-details-public")).publicEquipmentRows(item.id, item.category, s as Record<string, unknown>);
  const ideas = await itemIdeasData(s as Record<string, unknown>, item, price); // ideas list #1 #3 #5 #17 (each Off)
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-item-page={item.slug}>
        <h1 className="text-4xl font-extrabold">{titleCase(itemTitle(s, item.name))}</h1>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {item.imageUrl && <img src={item.imageUrl} alt={item.name} className="mt-8 aspect-[4/3] w-full rounded-2xl object-cover" />}
        {/* coverage A683 (switch siteSoldOutOn, Off): the booked up badge on the item's own page too (audit Dec 3) */}
        {(() => {
          const so = soldOutNow;
          return so && isSoldOutFn(so, item.name) ? <p data-sold-out className="mt-3 inline-block rounded-full bg-hu-deep px-3 py-1 text-sm font-bold text-white">{titleCase(so.label)}</p> : null;
        })()}
        {video && (
          <div className="mt-6 aspect-video w-full overflow-hidden rounded-2xl" data-item-video>
            <iframe src={video} title={item.name} loading="lazy" className="h-full w-full" allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
          </div>
        )}
        <div className="mt-6 space-y-4 text-lg leading-relaxed">
          <p>{item.description.trim() || itemDescription(s, item.name)}</p>
          {size && item.dimensions.trim() && <p data-item-size>{item.dimensions}</p>}
          {price !== null && <p className="font-bold" data-item-price>{price}</p>}
          {qLabel && owned !== null && <p data-item-quantity><span className="font-bold">{titleCase(qLabel)}:</span> {owned}</p>}
          {/* New plan P1-8: the Owner's public details for this item (off by default) */}
          {details.length > 0 && (
            <dl data-item-details className="grid gap-x-6 gap-y-3 rounded-2xl border border-hu-deep/10 bg-white p-5 sm:grid-cols-2">
              {details.map((d) => (
                <div key={d.field} data-item-detail={d.field}>
                  <dt className="text-sm font-bold opacity-70">{titleCase(d.label)}</dt>
                  <dd className="font-semibold">{d.text}</dd>
                </div>
              ))}
            </dl>
          )}
          {equip.length > 0 && (
            <dl data-item-equipment className="grid gap-x-6 gap-y-3 rounded-2xl border border-hu-deep/10 bg-white p-5 sm:grid-cols-2">
              {equip.map((d) => (
                <div key={d.label} data-item-equipment-row={d.label}>
                  <dt className="text-sm font-bold opacity-70">{titleCase(d.label)}</dt>
                  <dd className="font-semibold">{d.text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {avail && (
          <section className="mt-8 rounded-2xl border border-hu-deep/10 bg-white p-5" data-availability-info>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col font-bold">
                {titleCase(avail.label)}
                <input type="date" name="date" defaultValue={day ?? ""} className="mt-1 rounded-xl border border-hu-deep/20 px-3 py-2 font-normal" />
              </label>
              <button type="submit" className="rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{titleCase(avail.button)}</button>
            </form>
            {asked !== undefined && !day && <p className="mt-3" role="status">{avail.badDate}</p>}
            {answer && <p className="mt-3 font-bold" role="status" data-availability-answer={answer}>{answer === "free" ? avail.free : avail.booked}</p>}
            <p className="mt-2 text-sm opacity-80">{avail.note}</p>
          </section>
        )}
        {/* Ideas list Website #1, #3, #5, #17 (each its own switch, Off): photos and videos, free dates, compare, Google details */}
        <ItemIdeas d={ideas} />
        {/* W4 (switch siteReviewsOn, Off): the reviews the Owner linked to this item, the same as the home page's */}
        {(() => {
          const rs = reviewsForItem(s as Record<string, unknown>, item.name);
          return rs.length > 0 ? (
            <section className="mt-8" data-item-reviews>
              <h2 className="text-2xl font-extrabold">{titleCase(String((s as Record<string, unknown>).siteReviewsTitle ?? "What Customers Say"))}</h2>
              <ul className="mt-4 grid gap-4">
                {rs.map((r, i) => (
                  <li key={i} className="rounded-2xl border border-hu-deep/10 bg-hu-tint p-5">
                    <p className="flex gap-1" role="img" aria-label={`${r.stars} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={`h-5 w-5 ${n <= r.stars ? "fill-current" : "opacity-20"}`} />)}</p>
                    <blockquote className="mt-2 text-lg">{r.text}</blockquote>
                    <p className="mt-3 font-bold">{r.name}</p>
                    <p className="text-sm opacity-70">{r.source}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })()}
        <p className="mt-8">
          <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90">{titleCase(c.words.labels.callCard)}</a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
