import { notFound, permanentRedirect } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import type { Metadata } from "next";
import { getSiteContent } from "@/lib/site-content";
import { websiteSettings as getSettings } from "@/lib/setting-options"; // deep check addendum: Website channel rules
import { pageDescription, sitePages } from "@/lib/site-pages";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { faqJsonLd, type PageBlock } from "@/lib/site-page-blocks";
import { jsonLdHtml } from "@/lib/json-ld";
import { TEXTING_NUMBER_E164 } from "@/lib/sms-number";
import { priceLine } from "@/lib/price-display";
import { pageShownNow } from "@/lib/page-schedule";
import { pageFinalMove, pageSeo } from "@/lib/page-seo";

export const dynamic = "force-dynamic";

async function findPage(slug: string) {
  const s = (await getSettings()) as Record<string, unknown>;
  const pages = sitePages(s.sitePages);
  return pages.find((p) => p.slug === slug && p.on && pageShownNow(s, p.slug)) ?? null; // P1-15: publish dates (off by default)
}

/** The Owner's own pages (website plan item 67): title and description from the page, its own address. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await findPage((await params).slug);
  if (!p) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  const st = (await getSettings()) as Record<string, unknown>;
  const seo = pageSeo(st, p.slug); // P1-17 (off by default)
  const base: Metadata = { title: brandTitle(titleCase(p.title), st), description: pageDescription(p), alternates: { canonical: `/p/${p.slug}` } };
  return {
    ...base,
    ...(seo?.noindex ? { robots: { index: false, follow: true } } : {}),
    ...(seo?.image ? { openGraph: { images: [seo.image] } } : {}),
  };
}

/** One of the Owner's pages (Admin > All settings > Website: pages), shown only while it is on. */
export default async function OwnerPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const p = await findPage(slug);
  if (!p) {
    const to = pageFinalMove((await getSettings()) as Record<string, unknown>, slug); // P1-17 moves; only to a page shown now
    if (to && (await findPage(to))) permanentRedirect(`/p/${to}`);
    notFound();
  }
  const c = await getSiteContent();
  const faq = faqJsonLd(p.blocks);
  const prices = (await getSettings()) as unknown as Record<string, unknown>; // W-06 / new plan P1-9: the price display setting (today: as the prices switch)
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-owner-page={p.slug}>
        <h1 className="text-4xl font-extrabold">{titleCase(p.title)}</h1>
        <div className="mt-8 space-y-5 text-lg leading-relaxed">
          {/* Deep check W-06: blocks (plain paragraphs show as before) */}
          {await Promise.all(p.blocks.map((b, i) => block(b, i, c.phoneE164, prices)))}
        </div>
        {faq && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(faq) }} />}
      </main>
      <SiteFooter c={c} />
    </div>
  );
}

/** Catalog items of one category (deep check W-06 "Items" block): active, not in Garbage; photo, name and price. */
async function categoryItems(name: string) {
  try {
    const { db, schema } = await import("@/lib/db");
    const { and, asc, eq, isNull, sql } = await import("drizzle-orm");
    const [cat] = await db.select().from(schema.categories).where(and(sql`lower(${schema.categories.name}) = ${name.toLowerCase()}`, eq(schema.categories.active, true))).limit(1);
    if (!cat) return [];
    const { publicItemColumns } = await import("@/lib/public-catalog"); // NP-W23: public columns only
    const staffOnly = await (await import("@/lib/catalog-more")).hiddenFromWebsite(); // new plan A238 (catStaffOnlyOn Off = none)
    return (await db.select(publicItemColumns).from(schema.products).where(and(eq(schema.products.categoryId, cat.id), eq(schema.products.active, true), isNull(schema.products.trashedAt))).orderBy(asc(schema.products.name))).filter((i) => !staffOnly.has(i.id));
  } catch {
    return [];
  }
}

async function block(b: PageBlock, i: number, phoneE164: string, prices: Record<string, unknown>) {
  const btn = "inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90";
  switch (b.kind) {
    case "h2":
      return <h2 key={i} className="pt-4 text-2xl font-extrabold">{titleCase(b.text)}</h2>;
    case "list":
      return <ul key={i} className="list-disc space-y-1 pl-6">{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>;
    case "button": {
      const href = /^call$/i.test(b.target) ? `tel:${phoneE164}` : /^text$/i.test(b.target) ? `sms:${TEXTING_NUMBER_E164}` : b.target;
      const ext = href.startsWith("https://");
      return <p key={i}><a href={href} className={btn} data-page-button {...(ext ? { rel: "noopener", target: "_blank" } : {})}>{titleCase(b.label)}</a></p>;
    }
    case "picture":
      // eslint-disable-next-line @next/next/no-img-element
      return <img key={i} src={b.src} alt={b.alt} loading="lazy" decoding="async" className="w-full rounded-2xl" data-page-picture />;
    case "faq":
      return (
        <div key={i} data-page-faq>
          <h3 className="text-xl font-bold">{b.q}</h3>
          <p className="mt-1">{b.a}</p>
        </div>
      );
    case "items": {
      const items = await categoryItems(b.category);
      if (!items.length) return null;
      return (
        <ul key={i} className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-page-items>
          {items.map((x) => (
            <li key={x.id} className="rounded-2xl border border-hu-deep/10 bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {x.imageUrl && <img src={x.imageUrl} alt={x.name} loading="lazy" decoding="async" className="mb-3 aspect-[4/3] w-full rounded-xl object-cover" />}
              <h3 className="text-lg font-bold">{titleCase(x.name)}</h3>
              {priceLine(prices, x.priceCents) !== null && <p className="font-semibold" data-item-price>{priceLine(prices, x.priceCents)}</p>}
            </li>
          ))}
        </ul>
      );
    }
    default:
      return <p key={i}>{b.text}</p>;
  }
}
