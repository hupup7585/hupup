import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { brandTitle } from "@/lib/title-style";
import { getSiteContent } from "@/lib/site-content";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import { titleCase } from "@/lib/title-case";
import { cutAtWord } from "@/lib/meta-description";
import { blogDate, blogPage } from "@/lib/site-blog";

export const dynamic = "force-dynamic";

async function load() {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  return { s, page: await blogPage(s) };
}

export async function generateMetadata(): Promise<Metadata> {
  const { s, page } = await load();
  if (!page) return { title: "Page Unavailable | Hup Up Attractions", robots: { index: false, follow: true }, description: null };
  return {
    title: brandTitle(titleCase(page.words.heading), s),
    description: cutAtWord(page.words.intro),
    alternates: { canonical: "/blog" },
    ...(String(s.siteBlogWords ?? "").trim() ? {} : { robots: { index: false, follow: false } }),
  };
}

/** New plan (switch siteBlogOn, Off): the posts, newest first; each post is one of the Owner's own pages. */
export default async function Blog() {
  const { page } = await load();
  if (!page) notFound();
  const c = await getSiteContent();
  return (
    <div className="font-display text-hu-deep">
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6" data-blog-page>
        <h1 className="text-4xl font-extrabold">{titleCase(page.words.heading)}</h1>
        <p className="mt-4 text-lg leading-relaxed">{page.words.intro}</p>
        <ul className="mt-8 space-y-6">
          {page.posts.map((p) => (
            <li key={p.slug} className="rounded-2xl border border-hu-deep/10 bg-white p-5" data-blog-post={p.slug}>
              <h2 className="text-2xl font-bold">
                <a href={`/p/${p.slug}`} className="underline decoration-hu-yellow decoration-[3px] underline-offset-4">{titleCase(p.title)}</a>
              </h2>
              <p className="mt-1 text-sm font-semibold opacity-70"><time dateTime={p.date}>{blogDate(p.date)}</time></p>
              {p.excerpt && <p className="mt-3 leading-relaxed">{p.excerpt}</p>}
              <p className="mt-3"><a href={`/p/${p.slug}`} className="font-bold underline">{titleCase(page.words.more)}</a></p>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter c={c} />
    </div>
  );
}
