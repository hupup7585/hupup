import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { brandTitle } from "@/lib/title-style";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { titleCase } from "@/lib/title-case";
import { cutAtWord } from "@/lib/meta-description";
import { portfolioPage } from "@/lib/site-portfolio";

export const dynamic = "force-dynamic";

async function load() {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  return { s, page: portfolioPage(s) };
}

export async function generateMetadata(): Promise<Metadata> {
  const { s, page } = await load();
  if (!page) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return { title: brandTitle(titleCase(page.words.heading), s), description: cutAtWord(page.words.intro), alternates: { canonical: "/past-events" } };
}

/** Coverage A693 (switch sitePortfolioOn, Off): the Owner's photos of past events, each with his caption. */
export default async function PastEvents() {
  const { page } = await load();
  if (!page) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-5xl px-4 py-12 sm:px-6" data-portfolio-page>
        <h1 className="text-4xl font-extrabold">{titleCase(page.words.heading)}</h1>
        <p className="mt-4 text-lg leading-relaxed">{page.words.intro}</p>
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {page.photos.map((p, i) => (
            <li key={`${p.src}-${i}`} className="overflow-hidden rounded-2xl border border-hu-deep/10 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.src} alt={p.caption} loading={i < 2 ? undefined : "lazy"} className="aspect-[4/3] w-full object-cover" />
              <p className="p-4 font-semibold">{p.caption}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8">
          <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90">{titleCase(c.words.labels.callCard)}</a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
