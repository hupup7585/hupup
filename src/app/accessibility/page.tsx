import { notFound } from "next/navigation";
import { brandTitle } from "@/lib/title-style";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { a11yStatementPage } from "@/lib/a11y-statement";
import { titleCase } from "@/lib/title-case";
import { cutAtWord } from "@/lib/meta-description";

export const dynamic = "force-dynamic";

async function settings() {
  const { getSettings } = await import("@/lib/settings");
  return (await getSettings()) as Record<string, unknown>;
}
async function load() {
  return a11yStatementPage(await settings());
}

export async function generateMetadata() {
  const p = await load();
  // off: the same title as every page that is not there (the page itself answers "temporarily unavailable")
  if (!p) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return {
    // long list A audit (Dec 3, 2026): from the page's own words (the Owner's, or the draft on preview), editable in Admin
    title: brandTitle(titleCase(p?.heading ?? "Accessibility"), await settings()),
    description: cutAtWord(p?.paragraphs[0] ?? "") || undefined,
    alternates: { canonical: "/accessibility" },
    ...(p?.approved ? {} : { robots: { index: false, follow: false } }),
  };
}

/** New plan P1-14: the accessibility statement (off by default; no page while off). */
export default async function Accessibility() {
  const p = await load();
  if (!p) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-a11y-page>
        <h1 className="text-4xl font-extrabold">{p.heading}</h1>
        <div className="mt-6 space-y-4 text-lg leading-relaxed">
          {p.paragraphs.map((t, i) => <p key={i}>{t}</p>)}
        </div>
        <p className="mt-8 text-lg">
          <a href={`tel:${c.phoneE164}`} className="font-bold underline">{c.phoneDisplay}</a>
        </p>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
