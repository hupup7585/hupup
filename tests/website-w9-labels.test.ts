import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SITE_WORD_DEFAULTS, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import SiteFooterView from "@/components/site/SiteFooterView";

/*
 * Website Phase W9 (Admin handoff, website part, Nov 30, 2026): the small labels in the hero card, Our Hours and Contact
 * Us, and the three footer headings, are Admin settings (customer words), starting as today's exact words, each with a
 * plain-English explanation, always shown in Title Case. The footer on the error page (no database) shows the starting
 * words.
 */
const W9 = {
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
} as const;
const c = { logoUrl: null, categories: [], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "info@hupupattractions.com" };

describe("website Phase W9: labels and footer headings in Admin", () => {
  it("the starting words are exactly today's words", () => {
    for (const [k, v] of Object.entries(W9)) expect(SITE_WORD_DEFAULTS[k as keyof typeof W9], k).toBe(v);
    expect(siteWordsFrom({}).labels).toMatchObject({ callCard: "Call to Book", business: "Business", footerExplore: "Explore", footerContact: "Contact" });
  });
  it("each is editable as customer words with a plain-English explanation (footer headings in their own group)", () => {
    for (const k of Object.keys(W9)) {
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: k.startsWith("siteFooter") ? "Website: footer" : "Website: home page" });
      expect(configExplanation(k)?.what, k).toMatch(/now \\"|now "/);
    }
  });
  it("the footer shows the Admin headings in Title Case, and the starting words when none are given (the error page)", () => {
    const own = renderToStaticMarkup(createElement(SiteFooterView as never, { c, termsLink: false, headings: { explore: "browse the site", rentals: "Rentals", contact: "Contact" } }));
    expect(own).toContain(">Browse the Site</h2>");
    const plain = renderToStaticMarkup(createElement(SiteFooterView as never, { c, termsLink: false }));
    for (const h of ["Explore", "Rentals", "Contact"]) expect(plain).toContain(`>${h}</h2>`);
  });
  it("the home page reads the labels from Admin", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    // customerService: no longer shown on the home page (Abraham, Dec 3, 2026: the hours card shows the customer service hours only)
    for (const f of ["callCard", "business", "phone", "email", "area", "hours"]) expect(page, f).toContain(`{titleCase(w.labels.${f})}`);
    expect(readFileSync("src/components/site/SiteFooter.tsx", "utf8")).toContain("headings={{ explore: c.words.labels.footerExplore, rentals: c.words.labels.footerRentals, contact: c.words.labels.footerContact }}");
  });
});
