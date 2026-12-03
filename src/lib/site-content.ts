import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config, publicEmail } from "@/lib/config";
import { DELIVERY_CHARGES, SERVICE_AREA, deliveryChargeLines } from "@/lib/site-copy";
import { getSettings } from "@/lib/settings";
import { writtenShabbos } from "@/lib/written-shabbos";
import { siteWordsFrom, type SiteWords } from "@/lib/site-words";
import { hoursLines, officeOpenNow, todayHours } from "@/lib/business-hours";

async function officeHours(): Promise<SiteContent["officeHours"]> {
  const s = await getSettings();
  // written on the website: Shabbos (Abraham, Nov 30, 2026, 12:42 AM ET)
  return { lines: hoursLines(s).map(writtenShabbos), today: writtenShabbos(todayHours(new Date(), s)), openNow: officeOpenNow(new Date(), s), note: s.hoursWebsiteNote };
}

export type SiteContent = {
  logoUrl: string | null;
  /** Website plan item 69: the Terms page is on the live website (today's rule or the Owner's switch) */
  termsLive?: boolean;
  /** Our Rentals is on the home page (audit Dec 3, 2026): the footer's Rentals links jump to it, so they show only then */
  rentalsOn?: boolean;
  /** Website plan item 68: the style for changed brand colors ("" = today's colors) */
  colorsCss: string;
  serviceArea: { mainLabel: string; main: string; mainSub: string; officialName: string; alsoTitle: string; also: readonly string[]; region: string; zips?: { label: string; zips: string[] } | null };
  /** WB-39: the line under the towns, when Admin chose other than today's ("All in {region}. Delivery fee applies...") */
  areaLine?: string;
  /** New plan CF-3: footer also shows hours and service area (off = contact only, today). */
  footerHoursAreaOn?: boolean;
  /** New plan (switch siteContactButtonOn, Off): the corner Text Us / Call Us button's words; undefined = no button. */
  contactButton?: { text: string; call: string } | null;
  /** The Our Hours list exactly as the home page shows it (W9: hidden lines left out, the Motzei line when on); audit Dec 3. */
  hoursShown?: string[];
  /** Coverage A691 (switch siteMegaMenuOn, Off): the header's categories menu; null/undefined = none (today). */
  megaMenu?: import("@/lib/site-browse").MegaMenu | null;
  /** WB-38: the logo on light blue (header, footer, tab) and the Service Area card style */
  logoLook?: import("@/lib/site-logo-look").LogoLook;
  areaCardStyle?: import("@/lib/site-logo-look").AreaCardStyle;
  /** Business hours; null = hidden until set. */
  hours: string | null;
  /** Office hours from the shared business-hours settings (website Hours section and footer). */
  officeHours: { lines: string[]; today: string; openNow: boolean; note: string };
  email: string;
  phoneDisplay: string;
  phoneE164: string;
  categories: { id: number; name: string; description: string; slug: string }[];
  /** The home page's words from Admin (website Phase W2): the published values, starting as Abraham's approved text. */
  words: SiteWords;
  /** The delivery charges list, with the prices from Admin > Delivery settings. */
  deliveryCharges: { title: string; lines: readonly string[] };
};

/** Website content keys in app_settings (edited from /admin/website). */
export const SITE_KEYS = {
  logoUrl: "site.logoUrl",
  hours: "site.hours",
  email: "site.email",
} as const;

export { slugify } from "@/lib/site-defaults";
import { DEFAULT_CATEGORIES, categorySlugs } from "@/lib/site-defaults";

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export async function getSiteContent(): Promise<SiteContent> {
  let settings = new Map<string, unknown>();
  let cats: SiteContent["categories"] = categorySlugs(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
  try {
    const rows = await db.select().from(schema.appSettings);
    settings = new Map(rows.map((r) => [r.key, r.value]));
    const dbCats = await db
      .select()
      .from(schema.categories)
      .where(and(eq(schema.categories.active, true)))
      .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
    if (dbCats.length) {
      cats = categorySlugs(dbCats.map((c) => ({ id: c.id, name: c.name, description: c.description }))); // D26
    }
  } catch (e) {
    console.error("site content: using defaults", e);
  }
  return {
    // Website plan item 68: the Owner's logo link (empty = today's logo) and brand colors
    logoUrl: await (async () => {
      try {
        // WB-51: by link (today), by upload, or both (logo-upload.ts)
        const { checkLogoUrl } = await import("@/lib/site-colors");
        const { chosenLogo } = await import("@/lib/logo-upload");
        return chosenLogo((await getSettings()) as Record<string, unknown>, checkLogoUrl) ?? str(settings.get(SITE_KEYS.logoUrl));
      } catch {
        return str(settings.get(SITE_KEYS.logoUrl));
      }
    })(),
    termsLive: await (await import("@/lib/legal-pages")).termsLiveNow(),
    rentalsOn: await (async () => {
      try {
        const { homeSections } = await import("@/lib/home-sections");
        return homeSections(((await getSettings()) as Record<string, unknown>).siteHomeSections).some((x) => x.key === "rentals" && x.on);
      } catch {
        return true;
      }
    })(),
    colorsCss: await (async () => {
      try {
        const m = await import("@/lib/site-colors");
        const st = (await getSettings()) as Record<string, unknown>;
        const d = await import("@/lib/decided-alternatives"); // decided items: look alternatives (none = today)
        return [m.colorsCss(m.siteColors(st.siteColors)), d.decidedCss(d.decidedLook(st))].filter(Boolean).join("\n");
      } catch {
        return "";
      }
    })(),
    // Website plan item 66 (Dec 2, 2026): the Service Area box's words and towns from Admin (starting as today's)
    serviceArea: await (async () => {
      try {
        const a = siteWordsFrom(await getSettings()).area;
        const st = (await getSettings()) as Record<string, unknown>;
        const { townsShown, zipLine } = await import("@/lib/decided-alternatives"); // W7: Middletown only when turned on
        return { ...SERVICE_AREA, mainLabel: a.mainLabel, main: a.main, mainSub: a.mainSub, alsoTitle: a.alsoTitle, also: townsShown(a.towns, st), region: a.region, zips: zipLine(st as Record<string, unknown>) };
      } catch {
        return SERVICE_AREA;
      }
    })(),
    // WB-38: logo previews and Service Area card style (all off / today by default)
    ...(await (async () => {
      try {
        const m = await import("@/lib/site-logo-look");
        const st = (await getSettings()) as unknown as Record<string, unknown>;
        return { logoLook: m.logoLook(st), areaCardStyle: m.areaCardStyle(st) };
      } catch {
        return {};
      }
    })()),
    // WB-39 (Dec 2, 2026): keep "All in Orange County, NY." (today), take it out, or Abraham's own line
    areaLine: await (async () => {
      try {
        const { areaLineFor } = await import("@/lib/area-line");
        return areaLineFor((await getSettings()) as unknown as Record<string, unknown>) ?? undefined;
      } catch {
        return undefined;
      }
    })(),
    footerHoursAreaOn: await (async () => {
      try {
        const v = ((await getSettings()) as unknown as Record<string, unknown>).siteFooterHoursAreaOn;
        return v === true || v === "on" || v === "true";
      } catch {
        return false;
      }
    })(),
    hours: str(settings.get(SITE_KEYS.hours)),
    // Office hours from the business-hours settings (same source as the POS and hotline), plus Abraham's note.
    officeHours: await officeHours(),
    contactButton: await (async () => {
      try {
        return (await import("@/lib/site-widgets")).contactButton((await getSettings()) as Record<string, unknown>);
      } catch {
        return null;
      }
    })(),
    megaMenu: await (async () => {
      try {
        const st = (await getSettings()) as unknown as Record<string, unknown>;
        if (st.siteMegaMenuOn !== true) return null;
        const cats = await (await import("@/lib/category-pages")).landingCategories();
        return (await import("@/lib/site-browse")).megaMenu(st, cats);
      } catch {
        return null;
      }
    })(),
    hoursShown: await (async () => {
      try {
        const st = await getSettings();
        const { websiteCsHoursLines } = await import("@/lib/business-hours");
        const d = await import("@/lib/decided-alternatives");
        const m = d.mutzeLine(st as never);
        // Abraham, Dec 3, 2026: customer service hours only, the same rows as the home page's Our Hours card
        return [...d.hoursShown(websiteCsHoursLines(st), st as never), ...(m ? [m] : [])].map(writtenShabbos);
      } catch {
        return undefined;
      }
    })(),
    // Website plan item 68 (Dec 2, 2026): the phone and email the website shows, from Admin (today's as the start)
    ...(await (async () => {
      try {
        const b = siteWordsFrom(await getSettings()).business;
        return { email: b.email, phoneDisplay: b.phone, phoneE164: b.phoneE164 };
      } catch {
        return { email: publicEmail(process.env, str(settings.get(SITE_KEYS.email))), phoneDisplay: config.hotlineDisplay, phoneE164: config.hotlineE164 };
      }
    })()),
    categories: cats,
    words: await (async () => {
      const s = await getSettings();
      const w = siteWordsFrom(s);
      // the Owner's pages that are on and in the menu (website plan item 67), after the published links
      const { sitePages } = await import("@/lib/site-pages");
      const { pageShownNow } = await import("@/lib/page-schedule"); // P1-15: publish dates (off by default)
      const extra = sitePages((s as Record<string, unknown>).sitePages).filter((p) => p.on && p.inMenu && pageShownNow(s as Record<string, unknown>, p.slug)).map((p) => [p.title, `/p/${p.slug}`] as [string, string]);
      const nav = extra.length ? (await import("@/lib/site-nav")).withOwnerPages(w.nav, extra) : w.nav;
      // links to home sections that are switched off are left out of the menu (audit Dec 3, 2026)
      const shownNav = (await import("@/lib/home-sections")).navWithoutHidden(nav, (s as Record<string, unknown>).siteHomeSections);
      // and without links to pages that are off, e.g. /faq while the questions page is off (audit Dec 3, 2026)
      const off = await import("@/lib/nav-off-pages");
      return { ...w, nav: off.navWithoutOffPages(shownNav, await off.pageShownFor(s as Record<string, unknown>)) };
    })(),
    deliveryCharges: await (async () => {
      try {
        const { flatPrices } = await import("@/lib/delivery-flat");
        const ds = (await getSettings()) as unknown as Record<string, unknown>;
        // WF-31 (Off to start): the two-zone fee shows the Owner's own words, or no list while they are empty
        if (ds.deliveryTwoZoneOnly === true || ds.deliveryTwoZoneOnly === "true") {
          const { twoZoneChargeLines } = await import("@/lib/site-copy");
          const kj = Number(ds.deliveryFeeKjCents);
          const area = Number(ds.deliveryFeeAreaCents);
          return twoZoneChargeLines(ds.deliveryTwoZoneSiteWords, Number.isInteger(kj) && kj >= 0 ? kj : 1000, Number.isInteger(area) && area >= 0 ? area : 1500);
        }
        return deliveryChargeLines(flatPrices(ds as never));
      } catch {
        return DELIVERY_CHARGES;
      }
    })(),
  };
}

/**
 * The phone and email the website shows (Admin > Website: business details, website plan item 68), for the pages and
 * page details that are not built from getSiteContent. The hotline number and public email when the database cannot be
 * read. Not used by SMS Terms or the pay pages: those keep the hotline number (texting registration and pay line).
 */
export async function websiteContact(): Promise<{ phoneDisplay: string; phoneE164: string; email: string }> {
  try {
    const b = siteWordsFrom(await getSettings()).business;
    return { phoneDisplay: b.phone, phoneE164: b.phoneE164, email: b.email };
  } catch {
    return { phoneDisplay: config.hotlineDisplay, phoneE164: config.hotlineE164, email: publicEmail() };
  }
}
