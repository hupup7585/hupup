import { afterHoursLine, announcementNow, closuresNow } from "@/lib/announcements";
import * as siteWidgets from "@/lib/site-widgets";
import AnnouncementPopup from "@/components/site/AnnouncementPopup";
import { inquiryFormOn, inquiryWordsFor } from "@/lib/inquiries";
import { jsonLdHtml } from "@/lib/json-ld";
import { Fragment } from "react";
import { seoMetadata } from "@/lib/site-seo";
import type { Metadata } from "next";
import { websiteCsHoursLines, websiteOpeningHoursSpec } from "@/lib/business-hours";
import VisitorCityLine from "@/components/site/VisitorCityLine";
import { visitorCityWords } from "@/lib/site-visitor-city";
import { CalendarCheck, ClipboardCheck, Headset, ListChecks, Mail, MapPin, PartyPopper, Phone, PhoneCall, Search, Star, Store, Truck } from "lucide-react";
import { getSiteContent } from "@/lib/site-content";
import { config } from "@/lib/config";
import { BUSINESS_NAME_NB, CATALOG_LINE, keepName, whyLabel, whyRows, keepTimesTogether, rangeOnOneLine, noLonelyWord, serviceAreaPlaces, SERVICE_AREA_MAP_URL } from "@/lib/site-copy";
import { theme } from "@/lib/theme";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import ServiceAreaC from "@/components/site/ServiceAreaC";
import { catalogLineMode as catalogLineModeFor, greyLineFor, hoursShown as hoursShownLines, mutzeLine as mutzeLineFor, samplePhoneOn } from "@/lib/decided-alternatives";
import { SMS_GREY_LINE as SMS_GREY_LINE_SHORT } from "@/lib/sms-grey-line";
import { sitePhotos as sitePhotosList } from "@/lib/logo-upload";
import StayInformed from "@/components/site/StayInformed";
import { smsSignupNotActive, smsTermsV2Active, webConsentCopy } from "@/lib/sms-terms-v2";
import { smsNumberDisplay } from "@/lib/sms-number";
import { signUpsDisabledReason } from "@/app/text-alerts/actions";
import { websiteSettings as getSettings } from "@/lib/setting-options"; // deep check addendum: Website channel rules
import CatalogRequest from "@/components/site/CatalogRequest";

/** Rental icon tiles all light blue (preview first; live after Abraham OKs the screenshot). */
const RENTAL_TILES_LIVE_APPROVED = true; // Abraham approved, Nov 19, 2026
const rentalTilesOneColor = () => RENTAL_TILES_LIVE_APPROVED || process.env.VERCEL_ENV !== "production";
import { websiteCatalogFormShown } from "@/lib/catalog-request";
import { CallButton, ICON_STROKE, IconTile, SectionBreak, SectionTitle, Wave, categoryIcon } from "@/components/site/parts";
import { titleCase } from "@/lib/title-case";
import { writtenShabbos } from "@/lib/written-shabbos";
import { breakAfter, parseSectionBreaks } from "@/lib/section-breaks";

export const revalidate = 60; // hours and catalog come from Admin; saves also refresh right away

/** Title and description from Admin (website Phase W3, search listing), starting as today's; the rest as before. */
export async function generateMetadata(): Promise<Metadata> {
  return seoMetadata("home", {
    alternates: { canonical: "/" },
    openGraph: {
      title: "Hup Up Attractions | Bounce House, Laser Tag & Paddle Boat Rentals",
      description: `Friendly party rentals for birthdays, schools and celebrations in Kiryas Joel and Orange County, NY. Call ${(await (await import("@/lib/site-content")).websiteContact()).phoneDisplay} to book.`, // the website's phone (Admin, item 68)
      type: "website",
      siteName: "Hup Up Attractions",
    },
  });
}


const WHY_ICONS = [PartyPopper, ListChecks, PhoneCall, Headset, Truck, ClipboardCheck];
const STEP_ICONS = [Search, PhoneCall, CalendarCheck];

export default async function Home() {
  const c = await getSiteContent();
  const settings = await getSettings();
  // Ideas list Website #18 and #19 (each Off)
  const W2 = await import("@/lib/web-ideas-2");
  const holyNote = await W2.holyBanner(settings as unknown as Record<string, unknown>).catch(() => null);
  const googleMap = (() => {
    const st = settings as unknown as Record<string, unknown>;
    const w = W2.googleWords(st);
    if (!w) return null;
    const embed = W2.googleEmbedUrl(st.siteGooglePlace), profile = W2.profileUrl(st.siteGoogleProfileUrl);
    return embed || profile ? { w, embed, profile } : null;
  })();
  // The home page's words from Admin (website Phase W2): the published values, starting as Abraham's approved text
  const w = c.words;
  // New plan CF-1: the slogan in capitals only when Admin's switch is on (Off = Title Case, today)
  const slogan = (await import("@/lib/slogan-caps")).sloganShown(titleCase(w.slogan), settings as unknown as Record<string, unknown>);
  /** The line under the slogan, split after its first sentence (wording unchanged). */
  const INTRO_FIRST = w.intro.slice(0, w.intro.indexOf("!") + 1);
  const INTRO_REST = w.intro.slice(w.intro.indexOf("!") + 1).trim();
  // Deep check W-05: description, town, price range, profile links and map pin from Admin (defaults = today's data)
  const { schemaParts } = await import("@/lib/site-schema");
  const { description: schemaDescription, town: schemaTown, ...schemaExtra } = schemaParts(settings as unknown as Record<string, unknown>, (await import("@/lib/business-location")).businessLocation());
  const { reviewsJsonLd, shownReviews } = await import("@/lib/site-reviews");
  const reviews = shownReviews(settings as unknown as Record<string, unknown>);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: "Hup Up Attractions",
    description: schemaDescription,
    telephone: c.phoneE164.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "+1-$1-$2-$3"), // the website's phone (Admin, item 68)
    email: c.email,
    url: config.siteUrl(),
    logo: c.logoUrl || `${config.siteUrl()}/brand/hupup-logo-320.png`, // deep check 08:58 D27: the site logo (site.logoUrl is never set)
    address: { "@type": "PostalAddress", ...(c.words.business.address ? { streetAddress: c.words.business.address } : {}), addressLocality: schemaTown, addressRegion: "NY", addressCountry: "US" },
    ...schemaExtra,
    // Deep check W-10: rating data only while the reviews section is on and has real reviews (Off = none, as today)
    ...reviewsJsonLd(reviews),
    areaServed: [
      { "@type": "Place", name: `${c.serviceArea.main}, NY`, alternateName: `${c.serviceArea.officialName}, NY` },
      ...serviceAreaPlaces(c.serviceArea) // the towns from Admin (website plan item 66)
        .slice(1)
        .map((name) => ({ "@type": "Place", name: `${name}, NY` })),
      { "@type": "AdministrativeArea", name: c.serviceArea.region.replace(", NY", ", New York") },
    ],
    // Regular weekly hours from the Hours page, the same schedule as the Our Hours list (Friday closes at midday, so it is
    // listed in the Hours section; closed Shabbes, Yom Tov and the night after them).
    // WB-53: Friday too when Admin chose so (out = left out, as today)
    openingHoursSpecification: await (async () => {
      const base = websiteOpeningHoursSpec(settings, "cs"); // Abraham, Dec 3, 2026: the website shows customer service hours only
      const st = settings as unknown as Record<string, unknown>;
      const fri = await (await import("@/lib/google-friday")).googleFridaySpec(st);
      return fri ? [...base, fri] : base;
    })(),
    // Long list item 6 (Abraham, Dec 2, 2026, 8:20 PM ET): what the business rents, as shown in Our Rentals (the same
    // names and descriptions as the page, from the Admin catalog; no prices, as the page shows none)
    ...(c.categories.length
      ? {
          hasOfferCatalog: {
            "@type": "OfferCatalog",
            name: "Rentals",
            itemListElement: c.categories.map((cat) => ({
              "@type": "Offer",
              itemOffered: { "@type": "Service", name: cat.name, ...(cat.description ? { description: cat.description } : {}), url: `${config.siteUrl()}/#${cat.slug}` },
            })),
          },
        }
      : {}),
  };

  // Website plan item 67 (Abraham, Dec 2, 2026): the home page sections, in the Owner's order, each on or off
  const sectionList = (await import("@/lib/home-sections")).homeSections((await getSettings())["siteHomeSections" as never]);
  const breakSpots = parseSectionBreaks((await getSettings())["siteSectionBreaks" as never]).spots; // WB-37
  const SECTIONS: Record<string, React.ReactNode> = {
    top: (
      <>
        {/* HERO: big type on the left, a bold "call to book" board on the right */}
        <section className="bg-hu-sky">
          <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-10 px-4 pb-8 pt-10 sm:px-6 lg:grid-cols-[1.25fr_1fr] lg:gap-14 lg:pb-12 lg:pt-16">
            <div>
              <span className="hu-sticker -rotate-2">{titleCase(w.sections.heroSticker)}</span>
              <h1 className="mt-5 text-[2.15rem] min-[360px]:text-[2.5rem] font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-[4.1rem]" {...(slogan.label ? { "aria-label": slogan.label } : {})}>{slogan.text}</h1>
              {/* Abraham's exact wording, in sentence case (capitals guide, Nov 30, 2026: no ALL CAPS); the first sentence stays on one line on desktop */}
              <p data-hero-subtitle className="mt-5 max-w-xl text-base font-semibold leading-relaxed min-[400px]:text-[17px] xl:max-w-none xl:text-base">
                <span className="xl:block xl:whitespace-nowrap">{INTRO_FIRST}</span> {keepName(INTRO_REST)}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                {/* Same navy trim as Explore Our Rentals beside it (Abraham) */}
                <CallButton phone={c.phoneE164} label={titleCase(w.buttons.heroCall)} className="!min-h-14 border-2 border-hu-deep !px-5 text-lg min-[360px]:!px-8" />
                <a href="#rentals" className="hu-btn-outline !min-h-14 !px-5 text-lg min-[360px]:!px-8">
                  {titleCase(w.buttons.heroExplore)}
                </a>
              </div>
            </div>

            <div className="relative">
              <div className="rounded-[2rem] border-[3px] border-hu-deep bg-white p-6 shadow-[8px_8px_0_#123D73] sm:p-8">
                <p className="text-sm font-extrabold tracking-[0.18em] text-hu-deep/70">{titleCase(w.labels.callCard)}</p>
                <a data-hero-phone href={`tel:${c.phoneE164}`} className="mt-1 flex items-center gap-3 whitespace-nowrap text-[1.7rem] font-extrabold leading-tight min-[400px]:text-[2rem] sm:text-[2.6rem]">
                  <Phone className="h-7 w-7 shrink-0 sm:h-9 sm:w-9" strokeWidth={ICON_STROKE} aria-hidden />
                  {c.phoneDisplay}
                </a>
                <ul className="mt-6 divide-y-2 divide-hu-deep/10 border-t-2 border-hu-deep/10">
                  {c.categories.map((cat) => (
                    <li key={cat.id}>
                      <a href={`#${cat.slug}`} className="flex items-center gap-4 py-3.5 text-lg font-bold hover:underline">
                        <IconTile icon={categoryIcon(cat.name)} tone="sky" />
                        {cat.name}
                      </a>
                    </li>
                  ))}
                </ul>
                {/* Delivery note inside the card, left-aligned with the rentals (Abraham: no corner circle) */}
                <p data-hero-delivery className="flex items-center gap-4 border-t-2 border-hu-deep/10 pt-3.5 text-base font-semibold text-hu-deep/85">
                  <span className="grid w-12 shrink-0 place-items-center" aria-hidden>
                    <Truck className="h-6 w-6" strokeWidth={ICON_STROKE} />
                  </span>
                  {w.heroDelivery}
                </p>
              </div>
            </div>
          </div>
          <Wave fill={theme.white} />
        </section>
      </>
    ),
    rentals: (
      <>
        {/* OUR RENTALS: full-width numbered rows (not a card grid) */}
        <section id="rentals" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle kicker={w.sections.rentalsKicker} title={titleCase(w.sections.rentalsTitle)} />
            {/* Same faint divider as Hours, Contact and Service Area (Abraham): no strong navy line under the heading */}
            <div className="mt-10 border-t-2 border-hu-deep/10" data-rentals-list>
              {c.categories.map((cat, i) => (
                <article
                  id={cat.slug}
                  key={cat.id}
                  className="grid scroll-mt-24 gap-5 border-b-2 border-hu-deep/15 py-8 sm:grid-cols-[auto_1fr] sm:gap-8 lg:grid-cols-[auto_1fr_auto] lg:items-center lg:py-10"
                >
                  <div className="sm:self-start lg:self-center">
                    {/* Abraham, Nov 19, 2026 ("something is fishy"): the tiles alternated yellow, blue, yellow by row position, so two
                        rows were all yellow next to their yellow button and the middle one was blue. On preview every tile is
                        light blue and every button yellow: two colors with one job each. Live keeps the old look until his OK. */}
                    <IconTile icon={categoryIcon(cat.name)} tone={rentalTilesOneColor() ? "sky" : i % 2 === 0 ? "yellow" : "sky"} size="lg" />
                  </div>
                  <div>
                    <h3 className="text-2xl font-extrabold leading-tight sm:text-4xl">{cat.name}</h3>
                    <p className="mt-3 max-w-2xl text-lg leading-relaxed text-hu-deep/85">{cat.description}</p>
                  </div>
                  <CallButton phone={c.phoneE164} className="w-full sm:col-start-2 sm:w-fit lg:col-start-auto" />
                </article>
              ))}
            </div>
            {/* Email me the catalog (Abraham, Nov 18, 2026): preview first, live after his OK. On preview the
                whole catalog part is one formal white card (Catalog Section Design, Nov 18, 2026); the wording is unchanged. */}
            {websiteCatalogFormShown() && settings.siteCatalogCardOn !== false ? (
              <div data-catalog-card className="mt-8 rounded-xl border border-[#BFE0FF] bg-[#EEF7FF] p-5 text-hu-deep shadow-[0_2px_8px_rgba(18,61,115,0.08)] sm:p-7">
                <span aria-hidden className="mb-4 block h-1.5 w-20 rounded-full bg-hu-yellow" />
                {catalogLineModeFor(settings as never) === "mailto" && <p data-catalog-line className="text-[17px] leading-relaxed text-hu-deep sm:text-lg">
                  {CATALOG_LINE.before}
                  <a href={`mailto:${CATALOG_LINE.email}?subject=Catalog`} className="font-bold text-hu-deep underline decoration-hu-yellow decoration-[3px] underline-offset-4 [text-decoration-skip-ink:none]">
                    {CATALOG_LINE.email}
                  </a>
                  {CATALOG_LINE.after}
                </p>}
                <CatalogRequest codeWords={await (await import("@/lib/signup-code-mode")).codeWordsNow()} words={c.words.catalog} textMode={await (await import("@/lib/catalog-text-mode")).catalogTextModeForPage()} />
              </div>
            ) : (
              <p data-catalog-line className="mt-8 text-lg leading-relaxed text-hu-deep/85">
                {CATALOG_LINE.before}
                <a href={`mailto:${CATALOG_LINE.email}?subject=Catalog`} className="font-bold underline decoration-hu-yellow decoration-[3px] underline-offset-4 [text-decoration-skip-ink:none]">
                  {CATALOG_LINE.email}
                </a>
                {CATALOG_LINE.after}
              </p>
            )}
          </div>
        </section>
      </>
    ),
    why: (
      <>
        {/* WHY CHOOSE: split layout, icon checklist */}
        <section className="bg-hu-tint py-14 sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[min-content_minmax(0,1fr)] lg:items-center lg:gap-16">
            <div>
              <SectionTitle title={titleCase(w.sections.whyTitle)} compactLg />
              {/* Secondary line under the heading: 60% of the heading size at every width (Abram 10:52 PM); icon scales with the text; one solid yellow line under icon + number (Abram 2:10 PM) */}
              <a
                data-why-phone
                href={`tel:${c.phoneE164}`}
                className="relative mt-8 inline-flex items-center gap-[0.4em] text-[1.02rem] font-bold after:absolute after:inset-x-0 after:top-[calc(100%-0.43em+5px)] after:h-[3px] after:bg-hu-yellow after:content-[''] min-[370px]:text-[1.125rem] sm:text-[1.35rem] xl:text-[1.8rem]"
              >
                <Phone className="h-[0.9em] w-[0.9em] shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
                {c.phoneDisplay}
              </a>
            </div>
            <ul className="grid auto-rows-fr gap-x-10 sm:grid-cols-2">
              {w.why.map((item, i) => (
                <li key={item} className="flex w-full items-center gap-4 border-b-2 border-hu-deep/10 py-4 text-lg font-semibold">
                  <IconTile icon={WHY_ICONS[i]} tone="white" />
                  {(() => {
                    const rows = whyRows(item);
                    return rows ? (
                      <span data-why-rows className="min-w-0 flex-1">
                        <span className="block">{rows[0]}</span>{" "}
                        <span className="block">{rows[1]}</span>
                      </span>
                    ) : (
                      <span className="min-w-0 flex-1 [text-wrap:balance]">{whyLabel(item)}</span>
                    );
                  })()}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </>
    ),
    how: (
      <>
        {/* HOW IT WORKS: numbered timeline */}
        <section id="how-it-works" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle kicker={w.sections.howKicker} title={titleCase(w.sections.howTitle)} />
            <ol className="relative mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              <span className="absolute bottom-0 left-[2.2rem] top-0 w-1 rounded bg-hu-sky md:hidden" aria-hidden />
              <span className="absolute left-0 right-0 top-[2.2rem] hidden h-1 rounded bg-hu-sky md:block" aria-hidden />
              {w.steps.map(([step, word, text], i) => {
                const Icon = STEP_ICONS[i];
                return (
                  <li key={step} className="relative flex gap-5 md:block">
                    <span className="relative z-10 grid h-[4.4rem] w-[4.4rem] shrink-0 place-items-center rounded-full border-[3px] border-hu-deep bg-hu-yellow">
                      <Icon className="h-8 w-8" strokeWidth={ICON_STROKE} aria-hidden />
                    </span>
                    <div className="md:mt-5">
                      <p className="text-sm font-extrabold tracking-[0.18em] text-hu-deep/70">{titleCase(step)}</p>
                      <h3 className="text-2xl font-extrabold">{titleCase(word)}</h3>
                      <p className="mt-2 max-w-xs text-lg leading-relaxed text-hu-deep/85">{text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
            {/* Abraham's delivery sentence: at least as large as the step text, centered under the steps, truck icon kept */}
            <div className="mt-12 flex justify-center">
              <p data-delivery-note className="flex max-w-3xl items-start gap-4 rounded-3xl bg-hu-tint px-5 py-5 text-left text-lg font-semibold leading-relaxed sm:items-center sm:px-7 sm:text-xl">
                <Truck className="mt-1 h-8 w-8 shrink-0 sm:mt-0" strokeWidth={ICON_STROKE} aria-hidden />
                <span className="[text-wrap:pretty]">{noLonelyWord(w.howItWorksDelivery)}</span>
              </p>
            </div>
          </div>
        </section>
      </>
    ),
    area: (
      <>
        {/* SERVICE AREA: main area first and prominent, nearby towns clearly secondary */}
        {visitorCityWords(settings as unknown as Record<string, unknown>) && <VisitorCityLine /> /* audit Dec 4: only when the line can show, so no wasted request */}
        <ServiceAreaC c={c} />
      </>
    ),
    // Deep check W-10: What Customers Say, only the reviews Abraham pasted in and turned on (Off = nothing, as today)
    reviews: (
      <>
      {reviews.length > 0 && <section id="reviews" className="scroll-mt-20 bg-white py-14 sm:py-20" data-reviews>
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-center text-3xl font-extrabold sm:text-4xl">{titleCase(String((settings as unknown as Record<string, unknown>).siteReviewsTitle ?? "What Customers Say"))}</h2>
          <ul className="mt-10 grid gap-6 md:grid-cols-3">
            {reviews.map((r, i) => (
              <li key={i} className="rounded-3xl border border-hu-deep/10 bg-hu-tint p-6">
                <p className="flex gap-1 text-hu-deep" role="img" aria-label={`${r.stars} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={`h-5 w-5 ${n <= r.stars ? "fill-current" : "opacity-20"}`} />)}</p>
                <blockquote className="mt-3 text-lg">{r.text}</blockquote>
                <p className="mt-4 font-bold">{r.name}</p>
                <p className="text-sm opacity-70">{r.source}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>}
      </>
    ),
    call: (
      <>
        {/* FINAL CTA */}
        <section className="bg-hu-yellow">
          <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-20">
            <h2 className="text-3xl font-extrabold leading-tight sm:text-5xl">{titleCase(w.finalCtaTitle)}</h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg font-medium sm:text-xl">{keepName(w.finalCtaText)}</p>
            <a href={`tel:${c.phoneE164}`} className="mt-8 inline-flex min-h-14 items-center gap-3 rounded-full bg-hu-deep px-9 py-4 text-lg font-bold tracking-wide text-white hover:bg-[#0d2f5a]">
              <Phone className="h-5 w-5" strokeWidth={ICON_STROKE} aria-hidden /> {titleCase(w.buttons.callBand)}
            </a>
            <p className="mt-4 text-2xl font-extrabold">{c.phoneDisplay}</p>
          </div>
        </section>
      </>
    ),
    hours: (
      <>
        {/* CONTACT */}
        {/* HOURS: a dedicated, easy-to-find section right above Contact (Abraham 14:45 CST; preview only) */}
        {/* HOURS: Abraham's simple list, one line per day. No holidays on the website (the phone system handles them). */}
        {/* Abraham: left column (heading + 24/7 box) centered against the hours card; the box is white with a thin navy border (no second yellow block under the yellow Call Now band) */}
        <section id="hours" data-hours className="scroll-mt-20 bg-hu-tint py-14 sm:py-20">
          <div data-hours-grid className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 md:grid-cols-2 md:items-center md:gap-10">
            <div>
              <SectionTitle kicker={w.sections.hoursKicker} title={titleCase(w.sections.hoursTitle)} on="tint" />
              <a href={`tel:${c.phoneE164}`} data-hours-note className="mt-6 flex items-center gap-3 rounded-2xl border border-hu-deep bg-white p-4 text-lg font-bold text-hu-deep hover:underline">
                <PhoneCall className="h-6 w-6 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
                <span>{titleCase(w.hoursNote)}</span>
              </a>
            </div>
            {/* audit Dec 3: no rows at all (every customer service day closed, no closure notes) = no empty white box */}
            {(hoursShownLines(websiteCsHoursLines(settings), settings as never).length > 0 || Boolean(mutzeLineFor(settings as never)) || closuresNow(settings as Record<string, unknown>).length > 0) && (
            <ul data-hours-list className="divide-y-2 divide-hu-deep/10 rounded-2xl border-2 border-hu-deep/10 bg-white px-5 text-lg">
              {/* Abraham, Dec 3, 2026: "Make the hour should only shows the customer service open hours": the card lists only the
                  customer service hours (Hours page, Customer service), one row per day group; no separate Customer Service row */}
              {[...hoursShownLines(websiteCsHoursLines(settings), settings as never), ...(mutzeLineFor(settings as never) ? [mutzeLineFor(settings as never)!] : [])].map(writtenShabbos).map((line) => { /* written: Shabbos (Abraham, Nov 30, 2026, 12:42 AM ET); the phone speaks the same list with Shabbes */
                const i = line.indexOf(": ");
                return (
                  <li key={line} className="py-3">
                    <span className="block text-sm font-bold tracking-wider opacity-70">{titleCase(line.slice(0, i))}</span>
                    <span className="block whitespace-pre-line font-semibold">
                      {/* audit Dec 3: each time range stays on one line (a phone could break after the dash); same words */}
                      {keepTimesTogether(line.slice(i + 2)).split(" and ").map((r, k) => (
                        <Fragment key={k}>
                          {k > 0 && " and "}
                          <span className={rangeOnOneLine(r) ? "whitespace-nowrap" : undefined} data-hours-range>{r}</span>
                        </Fragment>
                      ))}
                    </span>
                  </li>
                );
              })}
              {/* New plan P1-12 (off by default; Abraham's decision today: no holidays on the website) */}
              {closuresNow(settings as Record<string, unknown>).map((t) => <li key={`closure-${t}`} className="py-3 font-bold" data-hours-closure>{t}</li>)}
            </ul>
            )}
            {afterHoursLine(settings as Record<string, unknown>) && <p data-hours-after className="text-lg font-semibold md:col-start-2">{afterHoursLine(settings as Record<string, unknown>)}</p>}
          </div>
        </section>
      </>
    ),
    contact: (
      <>
        <section id="contact" className="scroll-mt-20 bg-white py-14 sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 md:grid-cols-2 md:items-start md:gap-10">
            {/* Abraham: same as the other section headings (like the Our Hours heading): left-aligned, top of the column */}
            <SectionTitle kicker={w.sections.contactKicker} title={titleCase(w.sections.contactTitle)} />
            <ul data-contact-list className="divide-y-2 divide-hu-deep/10 border-y-2 border-hu-deep/10 text-lg">
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={Store} tone="sky" />
                <div>
                  <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.labels.business)}</p>
                  <div className="font-semibold">{BUSINESS_NAME_NB}</div>
                </div>
              </li>
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={Phone} tone="sky" />
                <div>
                  <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.labels.phone)}</p>
                  <div>
                    <a href={`tel:${c.phoneE164}`} className="font-semibold underline underline-offset-4">
                      {c.phoneDisplay}
                    </a>
                  </div>
                </div>
              </li>
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={Mail} tone="sky" />
                <div className="min-w-0">
                  <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.labels.email)}</p>
                  <div className="break-all">
                    <a href={`mailto:${c.email}`} className="font-semibold underline underline-offset-4">
                      {c.email}
                    </a>
                  </div>
                </div>
              </li>
              {/* Website plan item 68: the business address, only when the Owner set one */}
              {w.business.address && (
                <li className="flex items-center gap-4 py-4" data-business-address>
                  <IconTile icon={Store} tone="sky" />
                  <div>
                    <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.business.addressLabel)}</p>
                    <p className="font-semibold">{w.business.address}</p>
                  </div>
                </li>
              )}
              <li className="flex items-center gap-4 py-4">
                <IconTile icon={MapPin} tone="sky" />
                <div>
                  <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.labels.area)}</p>
                  <a
                    href={SERVICE_AREA_MAP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${c.serviceArea.main}, plus nearby ${c.serviceArea.region} towns: open in Google Maps (opens in a new tab)`}
                    data-service-area-map
                    className="group block cursor-pointer font-semibold"
                  >
                    {/* Abraham, Nov 25, 2026: one line at rest, under the town (same as phone and email); the second line
                        gets a lighter line only while the mouse is on the link */}
                    <span className="underline underline-offset-4">{c.serviceArea.main}</span>
                    <span data-area-sub className="block text-base font-medium no-underline decoration-current/40 underline-offset-4 group-hover:underline group-focus-visible:underline">Plus nearby {c.serviceArea.region} towns</span>
                  </a>
                </div>
              </li>
              {c.hours && (
                <li className="flex items-center gap-4 py-4">
                  <IconTile icon={CalendarCheck} tone="sky" />
                  <div>
                    <p className="text-sm font-bold tracking-wider opacity-70">{titleCase(w.labels.hours)}</p>
                    <div className="whitespace-pre-line font-semibold">{c.hours}</div>
                  </div>
                </li>
              )}
            </ul>
          </div>
        </section>
      </>
    ),
    stay: (
      <>
        {/* Stay Informed (Abraham, SMS v3): promo sign-up above the footer, only with the v3 SMS Terms */}
        {smsTermsV2Active() && !(await import("@/lib/signup-code-mode")).stayBoxHidden((await getSettings()) as Record<string, unknown>) && (
          <StayInformed greyLine={greyLineFor("home", settings as never, SMS_GREY_LINE_SHORT)} samplePhone={samplePhoneOn(settings as never)} codeWords={await (await import("@/lib/signup-code-mode")).codeWordsNow()} phoneExample={(await (await import("@/lib/site-a11y")).a11yExtrasOn()) ? (await import("@/lib/site-a11y")).PHONE_EXAMPLE_WORDS : null} marketingText={(await (await import("@/lib/website-promo-consent")).websitePromoConsent()).marketing} smsNumber={smsNumberDisplay()} notActive={smsSignupNotActive()} disabledReason={await signUpsDisabledReason()} done={{ title: c.words.signupDoneTitle, line: c.words.signupDoneLine }} words={{ kicker: c.words.stayKicker, title: c.words.stayTitle, intro: c.words.stayIntro }} joinedLine={c.words.promoJoinedLine} />
        )}
      </>
    ),
  };
  return (
    <div id="top" className="font-display text-hu-deep">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <SiteHeader logoUrl={c.logoUrl} logoSky={Boolean(c.logoLook?.header)} phoneDisplay={c.phoneDisplay} phoneE164={c.phoneE164} nav={c.words.nav} megaMenu={c.megaMenu} colorsCss={c.colorsCss} />

      <main id="main-content">
        {/* New plan P1-10: a seasonal announcement between its dates (off by default) */}
        {(() => {
          const note = announcementNow(settings as Record<string, unknown>);
          // new plan (choice siteAnnouncementStyle): the same words in a popup, once per visit; banner = today
          const sw = siteWidgets.widgetWords(settings as Record<string, unknown>);
          if (note && sw && siteWidgets.announcementStyle(settings as Record<string, unknown>) === "popup") return <AnnouncementPopup text={note} close={titleCase(sw.close)} />;
          return note ? <p role="note" data-announcement className="bg-hu-yellow px-4 py-3 text-center text-lg font-bold text-hu-deep">{note}</p> : null;
        })()}
        {/* Ideas list Website #19 (siteHolyBannerOn, Off): the automatic Shabbos and Yom Tov banner */}
        {holyNote && <p role="note" data-holy-banner className="bg-hu-tint px-4 py-3 text-center text-lg font-bold text-hu-deep">{holyNote}</p>}
        {(() => {
          // New plan P1-6 (Website-First p3 A): the schools, corporate and organizations line (off by default)
          const st = settings as Record<string, unknown>;
          if (st.siteOrgCalloutOn !== true || !inquiryFormOn("organization", st)) return null;
          const w = inquiryWordsFor(st);
          return (
            <section aria-label={titleCase(w.orgHeading)} data-org-callout className="bg-hu-tint px-4 py-8 text-center">
              <p className="mx-auto max-w-2xl text-lg font-semibold">{w.orgCallout}</p>
              <a href="/contact/organizations" className="mt-4 inline-block rounded-full bg-hu-deep px-6 py-3 font-bold text-white hover:opacity-90">{titleCase(w.orgButton)}</a>
            </section>
          );
        })()}
        {sectionList.filter((x) => x.on && x.key !== "stay").map((x, i, shown) => (
          <Fragment key={x.key}>
            {SECTIONS[x.key]}
            {/* WB-37: a section break with the logo at the spots the Owner chose (none today) */}
            {breakAfter(breakSpots, i, shown.length) && <SectionBreak logoUrl={c.logoUrl} />}
          </Fragment>
        ))}
        {/* Ideas list Website #18 (siteGoogleMapOn, Off): the business on a Google map and the Google profile link */}
        {googleMap && (
          <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6" data-google-map aria-label={titleCase(googleMap.w.heading)}>
            <h2 className="text-3xl font-extrabold">{titleCase(googleMap.w.heading)}</h2>
            {googleMap.embed && <iframe src={googleMap.embed} title={titleCase(googleMap.w.heading)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="mt-4 aspect-video w-full rounded-2xl border-0" />}
            {googleMap.profile && <p className="mt-4"><a className="font-bold underline" href={googleMap.profile} target="_blank" rel="noopener noreferrer">{titleCase(googleMap.w.profile)}</a></p>}
          </section>
        )}
      </main>

      {/* Decided item W2: the Owner's photos, only while Website photos is on (off = no photos, as decided) */}
      {(() => {
        const on = settings.sitePhotosOn === true || (settings.sitePhotosOn as unknown) === "on";
        const photos = on ? sitePhotosList(settings as never) : [];
        return photos.length ? (
          <section aria-label="Photos" data-site-photos className="bg-white py-10">
            <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-4 sm:px-6 md:grid-cols-3">
              {photos.map((p) => (
                <li key={p.url}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.alt} loading="lazy" className="aspect-[4/3] w-full rounded-2xl object-cover" />
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })()}
      {sectionList.some((x) => x.key === "stay" && x.on) && SECTIONS.stay}
      <SiteFooter c={c} />
    </div>
  );
}
