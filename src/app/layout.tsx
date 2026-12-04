import type { Metadata } from "next";
import "./globals.css";
import PhoneAutoFormat from "@/components/PhoneAutoFormat";
import VisitBeacon from "@/components/site/VisitBeacon";
import CookieConsent from "@/components/site/CookieConsent";
import TranslateLoader from "@/components/site/TranslateLoader";
import LeadPagesCounter from "@/components/site/LeadPagesCounter";
import { isLiveSite } from "@/lib/seo";
import { config } from "@/lib/config";

import { inter, poppins } from "./fonts";

const BASE_METADATA: Metadata = {
  // canonical and share links use the real site address, never a vercel.app one (item 7, Nov 25, 2026)
  metadataBase: new URL(config.siteUrl()),
  title: "Bounce House & Party Rentals in Kiryas Joel, NY | Hup Up Attractions",
  description:
    "Hup Up Attractions makes party planning easy with bounce house, laser tag, inflatable maze and paddle boat rentals in Kiryas Joel and Orange County, NY. Call (845) 777-7585.", // the phone follows Admin (generateMetadata below)
  // Only the live site is indexed; every preview stays noindex (SEO rule in CLAUDE.md).
  robots: isLiveSite() ? { index: true, follow: true } : { index: false, follow: false },
};

/** Website plan item 68: the description says the phone the website shows (Admin), today's number when unreadable. */
export async function generateMetadata(): Promise<Metadata> {
  const { websiteContact } = await import("@/lib/site-content");
  const phone = (await websiteContact()).phoneDisplay;
  // WB-38: the browser tab icon on light blue when the Owner turns it on (off = today's icon)
  let icons: Metadata["icons"] | undefined;
  try {
    const m = await import("@/lib/site-logo-look");
    if (m.logoLook((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).tab) icons = { icon: m.TAB_LOGO_SKY.icon, apple: m.TAB_LOGO_SKY.apple };
  } catch {
    icons = undefined;
  }
  return { ...BASE_METADATA, description: String(BASE_METADATA.description).replace("(845) 777-7585", phone), ...(icons ? { icons } : {}) };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Deep check W-11: the skip link, Off until Abraham approves its words (Admin: siteA11yExtrasOn)
  const a11y = await import("@/lib/site-a11y");
  const skip = await a11y.a11yExtrasOn();
  // Deep check W-09: the visit counter, Off by default, live site only
  const visits = isLiveSite() && (await (await import("@/lib/site-visits")).visitsOn());
  // Coverage A492/A383 (switch siteVisitDetailOn, Off): per-page views and tapped links, same counter
  const visitDetail = visits && (await (async () => {
    try {
      return (await import("@/lib/site-visit-detail")).visitDetailOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    } catch {
      return false;
    }
  })());
  // New plan (switch siteAnalyticsOn, Off): Google or Meta only after the visitor accepts the cookie notice, live site only
  const analytics = await (async () => {
    try {
      const a = await import("@/lib/site-analytics");
      const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
      return a.analyticsSetup(st) ?? a.analyticsPreview(st); // audit Dec 4: previews show the notice (draft words), load nothing
    } catch {
      return null;
    }
  })();
  // New plan (switch siteTranslateOn, Off; Weglot is a paid service waiting on Abraham's yes): the language button
  const translate = await (async () => {
    try {
      return (await import("@/lib/site-translate")).translateSetup((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    } catch {
      return null;
    }
  })();
  // Coverage A493 (switch siteLeadPagesOn, Off): the tab counts its own pages for the inquiry form
  const leadPages = await (async () => {
    try {
      return (await import("@/lib/lead-pages")).leadPagesOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    } catch {
      return false;
    }
  })();
  return (
    <html lang="en" className={`${poppins.variable} ${inter.variable}`}>
      <body className="font-sans antialiased">
        {skip && (
          <a href={`#${a11y.MAIN_ID}`} data-skip-link className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold focus:text-hu-deep focus:shadow">
            {a11y.SKIP_LINK_WORDS}
          </a>
        )}
        <PhoneAutoFormat />
        {visits && <VisitBeacon detail={visitDetail} />}
        {analytics && <CookieConsent words={analytics.words} ga4={analytics.ga4} ads={analytics.ads} pixel={analytics.pixel} clarity={analytics.clarity} choices={analytics.choices} />}
        {translate && <TranslateLoader code={translate} />}
        {leadPages && <LeadPagesCounter />}
        {children}
      </body>
    </html>
  );
}
