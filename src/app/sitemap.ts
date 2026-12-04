import type { MetadataRoute } from "next";
import { isLiveSite } from "@/lib/seo";
import { config } from "@/lib/config";

/** Rebuilt at least hourly, so the Owner's pages and the Terms switch reach Google within about an hour (website audit). */
export const revalidate = 3600;

/** Public pages, on the live site only (previews have no sitemap). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isLiveSite()) return [];
  const base = config.siteUrl(); // the real site address, never a vercel.app one (item 7, Nov 25, 2026)
  // the Owner's own pages that are on (website plan item 67)
  let own: string[] = [];
  try {
    const { getSettings } = await import("@/lib/settings");
    const { sitePages } = await import("@/lib/site-pages");
    const s = (await getSettings()) as Record<string, unknown>;
    const { pageShownNow } = await import("@/lib/page-schedule");
    const { pageNoindex } = await import("@/lib/page-seo");
    own = sitePages(s.sitePages).filter((p) => p.on && pageShownNow(s, p.slug) && !pageNoindex(s, p.slug)).map((p) => `/p/${p.slug}`);
  } catch {
    own = [];
  }
  // deep check W-08: item and town pages, only while they are switched on
  let landing: string[] = [];
  try {
    const { getSettings } = await import("@/lib/settings");
    landing = await (await import("@/lib/seo-landing")).landingPaths((await getSettings()) as Record<string, unknown>);
    landing.push(...(await (await import("@/lib/category-pages")).categoryPaths((await getSettings()) as Record<string, unknown>))); // new plan P1-7
    if ((await import("@/lib/site-portfolio")).portfolioPage((await getSettings()) as Record<string, unknown>) && String(((await getSettings()) as Record<string, unknown>).sitePortfolioWords ?? "").trim()) landing.push("/past-events"); // coverage A693 (Off)
    const sg = await import("@/lib/site-groups"); // coverage A194 (Off); empty collections left out (audit Dec 3)
    const st = (await getSettings()) as Record<string, unknown>;
    if (sg.collectionsShown(st).length) landing.push(...sg.collectionsWithItems(st, await (await import("@/lib/seo-landing")).landingItems()).map((c) => `/collections/${c.slug}`));
  } catch {
    landing = [];
  }
  // new plan P1-11 and P1-3/P1-6: the questions page and the inquiry forms, only while they show on the live site
  let newPlan: string[] = [];
  try {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as Record<string, unknown>;
    const { inquiryFormOn } = await import("@/lib/inquiries");
    newPlan = [...((await import("@/lib/faq")).faqPage(s) ? ["/faq"] : []), ...((await import("@/lib/a11y-statement")).a11yStatementPage(s)?.approved ? ["/accessibility"] : []), ...(inquiryFormOn("contact", s) ? ["/contact"] : []), ...(inquiryFormOn("organization", s) ? ["/contact/organizations"] : []), ...((await (await import("@/lib/site-blog")).blogPage(s)) && String(s.siteBlogWords ?? "").trim() ? ["/blog"] : [])];
  } catch {
    newPlan = [];
  }
  const paths = ["", "/privacy", ...((await (await import("@/lib/legal-pages")).termsLiveNow()) ? ["/terms"] : []), "/sms-terms", "/text-alerts", ...own, ...landing, ...newPlan];
  // deep check W-12: each page's last change, from its newest Admin publish (none = no date, as before)
  const { pageKeys, lastPublished } = await import("@/lib/sitemap-dates");
  const { SITE_WORD_KEYS } = await import("@/lib/site-words");
  return Promise.all(
    paths.map(async (p) => {
      const at = await lastPublished(pageKeys(p, SITE_WORD_KEYS));
      return { url: `${base}${p}`, ...(at ? { lastModified: at } : {}), changeFrequency: "monthly" as const, priority: p ? 0.3 : 1 };
    }),
  );
}
