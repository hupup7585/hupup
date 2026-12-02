import type { MetadataRoute } from "next";
import { isLiveSite } from "@/lib/seo";
import { termsActive } from "@/lib/rental-terms";
import { config } from "@/lib/config";

/** Public pages, on the live site only (previews have no sitemap). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isLiveSite()) return [];
  const base = config.siteUrl(); // the real site address, never a vercel.app one (item 7, Nov 25, 2026)
  // the Owner's own pages that are on (website plan item 67)
  let own: string[] = [];
  try {
    const { getSettings } = await import("@/lib/settings");
    const { sitePages } = await import("@/lib/site-pages");
    own = sitePages(((await getSettings()) as Record<string, unknown>).sitePages).filter((p) => p.on).map((p) => `/p/${p.slug}`);
  } catch {
    own = [];
  }
  return ["", "/privacy", ...(termsActive() ? ["/terms"] : []), "/sms-terms", "/text-alerts", ...own].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly", priority: p ? 0.3 : 1 }));
}
