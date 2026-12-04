import type { SiteWords } from "@/lib/site-words";

export type Part = { label: string; live: string; draft: string };
/** The home page and the other website pages, section by section (website Phases W2 and W6-W9), live beside the drafts. */
export function websiteSections(l: SiteWords, d: SiteWords): { section: string; items: Part[] }[] {
  const p = (label: string, pick: (w: SiteWords) => string): Part => ({ label, live: pick(l), draft: pick(d) });
  return [
    {
      section: "Top of the home page",
      items: [
        p("Yellow sticker", (w) => w.sections.heroSticker),
        p("Call button", (w) => w.buttons.heroCall),
        p("Button to Our Rentals", (w) => w.buttons.heroExplore),
        p("Big heading (slogan)", (w) => w.slogan),
        p("Line under the slogan", (w) => w.intro),
        p("Small label above the phone number", (w) => w.labels.callCard),
        p("Delivery line in the Call to book card", (w) => w.heroDelivery),
      ],
    },
    { section: "Our Rentals", items: [p("Small label", (w) => w.sections.rentalsKicker), p("Title", (w) => w.sections.rentalsTitle)] },
    {
      section: "Catalog card (in Our Rentals)",
      items: [
        p("Email button", (w) => w.catalog.email),
        p("Text button", (w) => w.catalog.text),
        p("Hint in the email box", (w) => w.catalog.emailHint),
        p("Hint in the phone box", (w) => w.catalog.phoneHint),
        p("After the email is sent", (w) => w.catalog.sent),
        p("After the text is sent", (w) => w.catalog.textSent),
        p("Email already sent today", (w) => w.catalog.again),
        p("Number already texted today", (w) => w.catalog.textAgain),
        p("Email address not valid", (w) => w.catalog.badEmail),
        p("Phone number not valid", (w) => w.catalog.badPhone),
        p("Could not send", (w) => w.catalog.failed),
      ],
    },
    { section: "Why Choose Hup Up Attractions", items: [p("Title", (w) => w.sections.whyTitle), p("The list", (w) => w.why.join("\n"))] },
    {
      section: "How It Works",
      items: [
        p("Small label", (w) => w.sections.howKicker),
        p("Title", (w) => w.sections.howTitle),
        ...l.steps.map((s, i) => ({ label: `${s[0]}`, live: `${s[1]}: ${s[2]}`, draft: `${d.steps[i][1]}: ${d.steps[i][2]}` })),
        p("Delivery sentence under the steps", (w) => w.howItWorksDelivery),
      ],
    },
    {
      section: "Service Area",
      items: [p("Small label", (w) => w.sections.areaKicker), p("Title", (w) => w.sections.areaTitle), p("Delivery note in the Kiryas Joel box", (w) => w.serviceAreaDeliveryNote), p("First card label", (w) => w.area.mainLabel), p("Main area", (w) => w.area.main), p("Line under the main area", (w) => w.area.mainSub), p("Second card label", (w) => w.area.alsoTitle), p("Nearby towns", (w) => w.area.towns.join(", ")), p("County", (w) => w.area.region)],
    },
    { section: "Yellow call band", items: [p("Heading", (w) => w.finalCtaTitle), p("Sentence", (w) => w.finalCtaText), p("Call button", (w) => w.buttons.callBand)] },
    {
      section: "Our Hours",
      items: [p("Small label", (w) => w.sections.hoursKicker), p("Title", (w) => w.sections.hoursTitle), p("Box beside the hours", (w) => w.hoursNote), p("Customer service label (not shown now: the card lists the customer service hours only, Dec 3, 2026)", (w) => w.labels.customerService)],
    },
    {
      section: "Contact Us",
      items: [
        p("Small label", (w) => w.sections.contactKicker),
        p("Title", (w) => w.sections.contactTitle),
        p("Label: business", (w) => w.labels.business),
        p("Label: phone", (w) => w.labels.phone),
        p("Label: email", (w) => w.labels.email),
        p("Label: service area", (w) => w.labels.area),
        p("Label: hours", (w) => w.labels.hours),
      ],
    },
    { section: "Stay Informed (bottom of the home page)", items: [p("Small label", (w) => w.stayKicker), p("Title", (w) => w.stayTitle), p("Line under the title", (w) => w.stayIntro)] },
    {
      section: "Get Text Updates page",
      items: [p("Heading", (w) => w.textUpdatesHeading), p("Line under the heading", (w) => w.textUpdatesIntro), p("After signing up: first line (also in Stay Informed)", (w) => w.signupDoneTitle), p("After signing up: second line", (w) => w.signupDoneLine), p("After the right sign-up code: promotions joined (also in Stay Informed)", (w) => w.promoJoinedLine)],
    },
    {
      section: "Pay page and after paying",
      items: [p("Line under the heading", (w) => w.pay.reviewTitle), p("Button", (w) => w.pay.button), p("Button while opening", (w) => w.pay.buttonPending), p("Line under the button", (w) => w.pay.secureLine), p("Not waiting for payment", (w) => w.pay.notWaiting), p("After paying: heading", (w) => w.pay.paidThanks), p("After paying: line", (w) => w.pay.paidBeingConfirmed), p("Card did not go through: heading", (w) => w.pay.failedTitle), p("Card did not go through: line", (w) => w.pay.failedLine)],
    },
    { section: "Business details (every page)", items: [p("Phone", (w) => w.business.phone), p("Email", (w) => w.business.email), p("Address (empty = none)", (w) => w.business.address || "(none)"), p("Label above the address", (w) => w.business.addressLabel)] },
    { section: "Menu links (every page and the footer)", items: [p("Links, in order", (w) => w.nav.map(([l, h]) => `${l} | ${h}`).join("\n"))] },
    { section: "Footer (every page)", items: [p("First column heading", (w) => w.labels.footerExplore), p("Second column heading", (w) => w.labels.footerRentals), p("Third column heading", (w) => w.labels.footerContact), p("Short description", (w) => w.footerBlurb)] },
  ];
}

