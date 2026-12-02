import { CATALOG_EMAIL_BUTTON, CATALOG_FORM_DRAFT, CATALOG_TEXT_BUTTON } from "@/lib/catalog-request-copy";
import { PROMO_JOINED_LINE } from "@/lib/signup-code-copy";
import { SERVICE_AREA } from "@/lib/site-copy";
import { NEW_PUBLIC_EMAIL, PUBLIC_PHONE_DISPLAY } from "@/lib/config";
import { NAV_DEFAULT_TEXT, checkNav, navLinks } from "@/lib/site-nav";
import { FINAL_CTA_TEXT, FINAL_CTA_TITLE, HOW_IT_WORKS_DELIVERY, INTRO, SERVICE_AREA_DELIVERY_NOTE, SLOGAN, STEPS, WEBSITE_HOURS_NOTE, WHY } from "@/lib/site-copy";

/**
 * Website words in Admin (Admin handoff, website Phase W2, Nov 27, 2026). The home page's own words are Admin settings
 * (All settings, group "Website: home page"), published only with the Owner's "I approve these exact words", with
 * drafts, history and undo. The starting value of each is exactly the wording Abraham approved in src/lib/site-copy.ts,
 * so nothing on the website changes until the Owner publishes a change.
 */
export const SITE_WORD_DEFAULTS = {
  siteSlogan: SLOGAN,
  siteIntro: INTRO,
  /** One line per item of "Why Choose Hup Up Attractions" (1 to 6 lines; each line has its own icon). */
  siteWhyList: WHY.join("\n"),
  siteStep1Word: STEPS[0][1],
  siteStep1Text: STEPS[0][2],
  siteStep2Word: STEPS[1][1],
  siteStep2Text: STEPS[1][2],
  siteStep3Word: STEPS[2][1],
  siteStep3Text: STEPS[2][2],
  siteHowItWorksDelivery: HOW_IT_WORKS_DELIVERY,
  siteHeroDelivery: "Delivery option available",
  siteServiceAreaDeliveryNote: SERVICE_AREA_DELIVERY_NOTE,
  siteFinalCtaTitle: FINAL_CTA_TITLE,
  siteFinalCtaText: FINAL_CTA_TEXT,
  siteHoursNote: WEBSITE_HOURS_NOTE,
  // Abraham, Nov 30, 2026, 12:29 AM ET (approved, final): the page shown right after a successful website text sign-up
  siteSignupDoneTitle: "Thank you, you are now signed up.",
  siteSignupDoneLine: "A confirmation text is on its way. You may reply STOP at any time to unsubscribe.",
  // Abraham, Nov 30, 2026, 10:16 PM ET (approved, as written): the page right after the right sign-up code, promotions joined
  siteSignupJoinedLine: PROMO_JOINED_LINE,
  // Website Phase W6 (Nov 30, 2026): more of the website's own words in Admin, starting as today's words exactly. The
  // opt-in (consent) words and the "up to 5 promo texts a year" line stay in code: they are the A2P opt-in record.
  siteTextUpdatesHeading: "Get Text Updates",
  siteTextUpdatesIntro: "Choose the texts you’d like from Hup Up Attractions. You can opt out at any time.",
  siteStayKicker: "Never miss a deal",
  siteStayTitle: "Stay Informed",
  siteStayIntro: "Be the first to hear about seasonal deals, specials, and new rentals from Hup Up Attractions.",
  // Website Phase W7 (Nov 30, 2026): the home page section titles, the small labels above them and the hero sticker
  siteHeroSticker: "Reservations by Phone",
  siteRentalsKicker: "What we rent",
  siteRentalsTitle: "Our Rentals",
  siteWhyTitle: "Why Choose Hup Up Attractions",
  siteHowKicker: "Booking is easy",
  siteHowTitle: "How It Works",
  siteAreaKicker: "Right to your door",
  siteAreaTitle: "Service Area",
  siteHoursKicker: "When to reach us",
  siteHoursTitle: "Our Hours",
  siteContactKicker: "Get in touch",
  siteContactTitle: "Contact Us",
  // Website Phase W8 (Nov 30, 2026): the catalog card's buttons, box hints and messages (the consent line and the fine
  // print stay in code: they are the opt-in record)
  siteCatalogEmailButton: CATALOG_EMAIL_BUTTON,
  siteCatalogTextButton: CATALOG_TEXT_BUTTON,
  siteCatalogEmailHint: CATALOG_FORM_DRAFT.placeholder,
  siteCatalogPhoneHint: CATALOG_FORM_DRAFT.phonePlaceholder,
  siteCatalogSent: CATALOG_FORM_DRAFT.sent,
  siteCatalogTextSent: CATALOG_FORM_DRAFT.textSent,
  siteCatalogAgain: CATALOG_FORM_DRAFT.again,
  siteCatalogTextAgain: CATALOG_FORM_DRAFT.textAgain,
  siteCatalogBadEmail: CATALOG_FORM_DRAFT.bad,
  siteCatalogBadPhone: CATALOG_FORM_DRAFT.badPhone,
  siteCatalogFailed: CATALOG_FORM_DRAFT.failed,
  // Website Phase W9 (Nov 30, 2026): the small labels in the hero card, Our Hours and Contact Us, and the footer headings
  siteCallCardLabel: "Call to Book",
  siteCustomerServiceLabel: "Customer Service",
  siteContactBusinessLabel: "Business",
  siteContactPhoneLabel: "Phone",
  siteContactEmailLabel: "Email",
  siteContactAreaLabel: "Service Area",
  siteContactHoursLabel: "Hours",
  siteFooterExplore: "Explore",
  siteFooterRentals: "Rentals",
  siteFooterContact: "Contact",
  // Website plan item 66 (Abraham, Dec 2, 2026): the Service Area box and the footer's short description, starting as
  // today's words exactly
  siteAreaMainLabel: SERVICE_AREA.mainLabel,
  siteAreaMain: SERVICE_AREA.main,
  siteAreaMainSub: SERVICE_AREA.mainSub,
  siteAreaAlsoTitle: SERVICE_AREA.alsoTitle,
  siteAreaTowns: SERVICE_AREA.also.join("\n"),
  siteAreaRegion: SERVICE_AREA.region,
  // Website plan item 66: the pay page and the page after paying ({number}, {order} and {phone} are filled in)
  // Website plan item 67: the menu links ("Label | address", one per line), today's links as the start
  siteNavLinks: NAV_DEFAULT_TEXT,
  // Website plan item 68: the business details the website shows (the website only: the phone line, texts and emails
  // keep their own); today's as the start; the address is empty (not shown) until the Owner adds one
  siteBusinessPhone: PUBLIC_PHONE_DISPLAY,
  siteBusinessEmail: NEW_PUBLIC_EMAIL,
  siteBusinessAddress: "",
  siteContactAddressLabel: "Address",
  siteHeroCallButton: "Call Now to Book",
  siteHeroExploreButton: "Explore Our Rentals",
  siteCallBandButton: "Call Now to Book",
  sitePayReviewTitle: "Review and Pay for Order #{number}",
  sitePayButton: "Continue to Secure Payment",
  sitePayButtonPending: "One Moment…",
  sitePaySecureLine: "You will pay on our payment provider\u2019s secure page.",
  sitePayNotWaiting: "This order is not waiting for payment. Questions? Call (845) 777-7585.",
  sitePaidThanks: "Thank You!",
  sitePaidBeingConfirmed: "{order} is being confirmed. You will receive a text as soon as it's done.",
  sitePaidFailedTitle: "Payment Did Not Go Through",
  sitePaidFailedLine: "Please try the link again, or call us at {phone}.",
  siteFooterBlurb: "Jumping balloons, laser tag, inflatable mazes, and paddle boats for parties, schools, celebrations, and special occasions. Reservations by phone.",
} as const;
export type SiteWordKey = keyof typeof SITE_WORD_DEFAULTS;
export const SITE_WORD_KEYS = Object.keys(SITE_WORD_DEFAULTS) as SiteWordKey[];

/** The most characters each one may have (keeps the page layout working on phones). */
export const SITE_WORD_MAX: Record<SiteWordKey, number> = {
  siteSlogan: 60,
  siteIntro: 300,
  siteWhyList: 300,
  siteStep1Word: 20,
  siteStep1Text: 120,
  siteStep2Word: 20,
  siteStep2Text: 120,
  siteStep3Word: 20,
  siteStep3Text: 120,
  siteHowItWorksDelivery: 120,
  siteHeroDelivery: 40,
  siteServiceAreaDeliveryNote: 80,
  siteFinalCtaTitle: 60,
  siteFinalCtaText: 200,
  siteHoursNote: 60,
  siteSignupDoneTitle: 80,
  siteSignupDoneLine: 200,
  siteSignupJoinedLine: 120,
  siteTextUpdatesHeading: 60,
  siteTextUpdatesIntro: 200,
  siteStayKicker: 40,
  siteStayTitle: 60,
  siteStayIntro: 200,
  siteHeroSticker: 40,
  siteRentalsKicker: 40,
  siteRentalsTitle: 60,
  siteWhyTitle: 60,
  siteHowKicker: 40,
  siteHowTitle: 60,
  siteAreaKicker: 40,
  siteAreaTitle: 60,
  siteHoursKicker: 40,
  siteHoursTitle: 60,
  siteContactKicker: 40,
  siteContactTitle: 60,
  siteCatalogEmailButton: 40,
  siteCatalogTextButton: 40,
  siteCatalogEmailHint: 60,
  siteCatalogPhoneHint: 60,
  siteCatalogSent: 200,
  siteCatalogTextSent: 200,
  siteCatalogAgain: 200,
  siteCatalogTextAgain: 200,
  siteCatalogBadEmail: 200,
  siteCatalogBadPhone: 200,
  siteCatalogFailed: 200,
  siteCallCardLabel: 40,
  siteCustomerServiceLabel: 40,
  siteContactBusinessLabel: 40,
  siteContactPhoneLabel: 40,
  siteContactEmailLabel: 40,
  siteContactAreaLabel: 40,
  siteContactHoursLabel: 40,
  siteFooterExplore: 40,
  siteFooterRentals: 40,
  siteFooterContact: 40,
  siteAreaMainLabel: 40,
  siteAreaMain: 40,
  siteAreaMainSub: 80,
  siteAreaAlsoTitle: 80,
  siteAreaTowns: 400,
  siteAreaRegion: 40,
  siteFooterBlurb: 240,
  sitePayReviewTitle: 60,
  sitePayButton: 40,
  sitePayButtonPending: 30,
  sitePaySecureLine: 120,
  sitePayNotWaiting: 160,
  sitePaidThanks: 40,
  sitePaidBeingConfirmed: 160,
  sitePaidFailedTitle: 60,
  sitePaidFailedLine: 160,
  siteHeroCallButton: 30,
  siteHeroExploreButton: 30,
  siteCallBandButton: 30,
  siteNavLinks: 600,
  siteBusinessPhone: 20,
  siteBusinessEmail: 80,
  siteBusinessAddress: 120,
  siteContactAddressLabel: 30,
};

/** The check for one website text, in plain English (null = fine). */
export function checkSiteWords(key: SiteWordKey, v: string): string | null {
  const t = v.replace(/\r/g, "").trim();
  // the business address may be empty: then the website shows none (as today)
  if (!t && key === "siteBusinessAddress") return null;
  if (!t) return "The website needs words here; it cannot be empty.";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (t.length > SITE_WORD_MAX[key]) return `Keep it to ${SITE_WORD_MAX[key]} characters or fewer, so it fits the page on phones (now ${t.length}).`;
  // CLAUDE.md: Middletown is served but never shown on the public website
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  // the filled-in parts must stay (the order number, the order, the phone number)
  const NEEDS: Partial<Record<SiteWordKey, string>> = { sitePayReviewTitle: "{number}", sitePaidBeingConfirmed: "{order}", sitePaidFailedLine: "{phone}" };
  const need = NEEDS[key];
  if (need && !t.includes(need)) return `Keep ${need} in the words: it is filled in with the ${need === "{number}" ? "order number" : need === "{order}" ? "order (\"Order #1234\" or \"Your order\")" : "hotline number"}.`;
  if (key === "siteNavLinks") return checkNav(t);
  if (key === "siteBusinessPhone" && !/^\([2-9]\d{2}\) [2-9]\d{2}-\d{4}$/.test(t)) return "Write the phone number like (845) 777-7585.";
  if (key === "siteBusinessEmail" && !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(t)) return "Write an email address, like info@hupupattractions.com.";
  if (key === "siteAreaTowns") {
    const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 12) return "Up to 12 towns: one per line.";
    if (lines.some((l) => l.length > 40)) return "Each town 40 characters or fewer.";
    return null;
  }
  if (key === "siteWhyList") {
    const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 6) return "Up to 6 lines: one per item (each line has its own picture).";
    if (lines.some((l) => l.length > 60)) return "Each line 60 characters or fewer.";
    return null;
  }
  if (t.includes("\n")) return "One line only (no line breaks).";
  return null;
}

export type SiteWords = {
  slogan: string;
  intro: string;
  why: string[];
  steps: [string, string, string][];
  howItWorksDelivery: string;
  heroDelivery: string;
  serviceAreaDeliveryNote: string;
  finalCtaTitle: string;
  finalCtaText: string;
  hoursNote: string;
  /** The text updates page, right after a successful sign-up (Abraham, Nov 30, 2026, 12:29 AM ET). */
  signupDoneTitle: string;
  signupDoneLine: string;
  /** After the right sign-up code, promotions joined (Abraham, Nov 30, 2026, 10:16 PM ET). */
  promoJoinedLine: string;
  /** Website Phase W6: the text updates page heading and intro, and the home page Stay Informed label, title and intro. */
  textUpdatesHeading: string;
  textUpdatesIntro: string;
  stayKicker: string;
  stayTitle: string;
  stayIntro: string;
  /** Website Phase W7: the home page section titles, the small labels above them and the hero sticker. */
  sections: { heroSticker: string; rentalsKicker: string; rentalsTitle: string; whyTitle: string; howKicker: string; howTitle: string; areaKicker: string; areaTitle: string; hoursKicker: string; hoursTitle: string; contactKicker: string; contactTitle: string };
  /** Website Phase W8: the catalog card's buttons, box hints and messages. */
  /** Website Phase W9: small labels and the footer headings. */
  labels: { callCard: string; customerService: string; business: string; phone: string; email: string; area: string; hours: string; footerExplore: string; footerRentals: string; footerContact: string };
  /** Website plan item 66: the Service Area box (the towns also go to Google's listing data) and the footer's description. */
  area: { mainLabel: string; main: string; mainSub: string; alsoTitle: string; towns: string[]; region: string };
  footerBlurb: string;
  /** Website plan item 68: the business details the website shows; address "" = none shown. */
  business: { phone: string; phoneE164: string; email: string; address: string; addressLabel: string };
  /** Website plan item 67: the menu links (top of every page and the footer's first column), [name, address]. */
  nav: [string, string][];
  /** Website plan item 66: the two buttons at the top and the yellow call band's button. */
  buttons: { heroCall: string; heroExplore: string; callBand: string };
  /** Website plan item 66: the pay page and the page after paying. */
  pay: { reviewTitle: string; button: string; buttonPending: string; secureLine: string; notWaiting: string; paidThanks: string; paidBeingConfirmed: string; failedTitle: string; failedLine: string };
  catalog: { email: string; text: string; emailHint: string; phoneHint: string; sent: string; textSent: string; again: string; textAgain: string; badEmail: string; badPhone: string; failed: string };
};

/** The words the website shows now: each published value, or its starting value when none is set or it is not valid. */
export function siteWordsFrom(s: Partial<Record<SiteWordKey, unknown>>): SiteWords {
  const get = (k: SiteWordKey) => {
    const v = s[k];
    return typeof v === "string" && checkSiteWords(k, v) === null ? v.replace(/\r/g, "").trim() : SITE_WORD_DEFAULTS[k];
  };
  return {
    slogan: get("siteSlogan"),
    intro: get("siteIntro"),
    why: get("siteWhyList").split("\n").map((l) => l.trim()).filter(Boolean),
    steps: [
      [STEPS[0][0], get("siteStep1Word"), get("siteStep1Text")],
      [STEPS[1][0], get("siteStep2Word"), get("siteStep2Text")],
      [STEPS[2][0], get("siteStep3Word"), get("siteStep3Text")],
    ],
    howItWorksDelivery: get("siteHowItWorksDelivery"),
    heroDelivery: get("siteHeroDelivery"),
    serviceAreaDeliveryNote: get("siteServiceAreaDeliveryNote"),
    finalCtaTitle: get("siteFinalCtaTitle"),
    finalCtaText: get("siteFinalCtaText"),
    hoursNote: get("siteHoursNote"),
    signupDoneTitle: get("siteSignupDoneTitle"),
    signupDoneLine: get("siteSignupDoneLine"),
    promoJoinedLine: get("siteSignupJoinedLine"),
    area: {
      mainLabel: get("siteAreaMainLabel"),
      main: get("siteAreaMain"),
      mainSub: get("siteAreaMainSub"),
      alsoTitle: get("siteAreaAlsoTitle"),
      towns: get("siteAreaTowns").split("\n").map((l) => l.trim()).filter(Boolean),
      region: get("siteAreaRegion"),
    },
    footerBlurb: get("siteFooterBlurb"),
    business: {
      phone: get("siteBusinessPhone"),
      phoneE164: `+1${get("siteBusinessPhone").replace(/\D/g, "")}`,
      email: get("siteBusinessEmail"),
      address: get("siteBusinessAddress"),
      addressLabel: get("siteContactAddressLabel"),
    },
    nav: navLinks(get("siteNavLinks")),
    buttons: { heroCall: get("siteHeroCallButton"), heroExplore: get("siteHeroExploreButton"), callBand: get("siteCallBandButton") },
    pay: {
      reviewTitle: get("sitePayReviewTitle"),
      button: get("sitePayButton"),
      buttonPending: get("sitePayButtonPending"),
      secureLine: get("sitePaySecureLine"),
      notWaiting: get("sitePayNotWaiting"),
      paidThanks: get("sitePaidThanks"),
      paidBeingConfirmed: get("sitePaidBeingConfirmed"),
      failedTitle: get("sitePaidFailedTitle"),
      failedLine: get("sitePaidFailedLine"),
    },
    textUpdatesHeading: get("siteTextUpdatesHeading"),
    textUpdatesIntro: get("siteTextUpdatesIntro"),
    stayKicker: get("siteStayKicker"),
    stayTitle: get("siteStayTitle"),
    stayIntro: get("siteStayIntro"),
    sections: {
      heroSticker: get("siteHeroSticker"),
      rentalsKicker: get("siteRentalsKicker"),
      rentalsTitle: get("siteRentalsTitle"),
      whyTitle: get("siteWhyTitle"),
      howKicker: get("siteHowKicker"),
      howTitle: get("siteHowTitle"),
      areaKicker: get("siteAreaKicker"),
      areaTitle: get("siteAreaTitle"),
      hoursKicker: get("siteHoursKicker"),
      hoursTitle: get("siteHoursTitle"),
      contactKicker: get("siteContactKicker"),
      contactTitle: get("siteContactTitle"),
    },
    labels: {
      callCard: get("siteCallCardLabel"),
      customerService: get("siteCustomerServiceLabel"),
      business: get("siteContactBusinessLabel"),
      phone: get("siteContactPhoneLabel"),
      email: get("siteContactEmailLabel"),
      area: get("siteContactAreaLabel"),
      hours: get("siteContactHoursLabel"),
      footerExplore: get("siteFooterExplore"),
      footerRentals: get("siteFooterRentals"),
      footerContact: get("siteFooterContact"),
    },
    catalog: {
      email: get("siteCatalogEmailButton"),
      text: get("siteCatalogTextButton"),
      emailHint: get("siteCatalogEmailHint"),
      phoneHint: get("siteCatalogPhoneHint"),
      sent: get("siteCatalogSent"),
      textSent: get("siteCatalogTextSent"),
      again: get("siteCatalogAgain"),
      textAgain: get("siteCatalogTextAgain"),
      badEmail: get("siteCatalogBadEmail"),
      badPhone: get("siteCatalogBadPhone"),
      failed: get("siteCatalogFailed"),
    },
  };
}
