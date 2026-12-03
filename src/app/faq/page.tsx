import { notFound } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { titleCase } from "@/lib/title-case";
import { cutAtWord } from "@/lib/meta-description";
import { jsonLdHtml } from "@/lib/json-ld";
import { faqJsonLdFor, faqPage } from "@/lib/faq";
import FaqList from "./FaqList";

export const dynamic = "force-dynamic";

async function load() {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  return { s, page: faqPage(s) };
}

export async function generateMetadata() {
  const { s, page } = await load();
  if (!page) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null }; // as the other pages that are off
  return {
    title: brandTitle(titleCase(page.words.heading), s),
    description: cutAtWord(page.words.intro),
    alternates: { canonical: "/faq" },
    ...(String(s.siteFaqWords ?? "").trim() ? {} : { robots: { index: false, follow: false } }),
  };
}

/** New plan P1-11: the FAQ page (off by default; no page at all while off or empty). */
export default async function Faq() {
  const { page } = await load();
  if (!page) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(faqJsonLdFor(page.items)) }} />
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-faq-page>
        <h1 className="text-4xl font-extrabold">{titleCase(page.words.heading)}</h1>
        <p className="mt-3 text-lg leading-relaxed">{page.words.intro}</p>
        <div className="mt-8">
          <FaqList items={page.items} words={page.words} searchFrom={page.searchFrom} />
        </div>
        <p className="mt-10">
          <a href={`tel:${c.phoneE164}`} className="inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90" data-faq-call>
            {titleCase(page.words.call)} {c.phoneDisplay}
          </a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
