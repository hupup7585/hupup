import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSiteContent } from "@/lib/site-content";
import { websiteSettings as getSettings } from "@/lib/setting-options"; // deep check addendum: Website channel rules
import { pageDescription, sitePages } from "@/lib/site-pages";
import { titleCase } from "@/lib/title-case";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";

export const dynamic = "force-dynamic";

async function findPage(slug: string) {
  const pages = sitePages((await getSettings())["sitePages" as never]);
  return pages.find((p) => p.slug === slug && p.on) ?? null;
}

/** The Owner's own pages (website plan item 67): title and description from the page, its own address. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await findPage((await params).slug);
  if (!p) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return { title: `${titleCase(p.title)} | Hup Up Attractions`, description: pageDescription(p), alternates: { canonical: `/p/${p.slug}` } };
}

/** One of the Owner's pages (Admin > All settings > Website: pages), shown only while it is on. */
export default async function OwnerPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await findPage((await params).slug);
  if (!p) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} colorsCss={c.colorsCss} />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-owner-page={p.slug}>
        <h1 className="text-4xl font-extrabold">{titleCase(p.title)}</h1>
        <div className="mt-8 space-y-5 text-lg leading-relaxed">
          {p.paragraphs.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
