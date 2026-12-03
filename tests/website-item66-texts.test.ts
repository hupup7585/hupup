import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/*
 * Website plan item 66 (Abraham, Dec 2, 2026): every website text in Admin with draft, approve and history. Added here:
 * the Service Area box (both labels, the main area, the line under it, the nearby towns, the county) and the footer's
 * short description, each starting as today's words exactly (R5: nothing changes until the Owner publishes). The
 * towns also feed Google's business details. Middletown is never shown (refused).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SITE_WORD_DEFAULTS, SITE_WORD_KEYS, checkSiteWords, siteWordsFrom } from "@/lib/site-words";
import { SERVICE_AREA, serviceAreaPlaces } from "@/lib/site-copy";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import SiteFooterView, { FOOTER_BLURB_DEFAULT } from "@/components/site/SiteFooterView";
import ServiceAreaC from "@/components/site/ServiceAreaC";

const NEW = ["siteAreaMainLabel", "siteAreaMain", "siteAreaMainSub", "siteAreaAlsoTitle", "siteAreaTowns", "siteAreaRegion", "siteFooterBlurb"] as const;

describe("item 66: Service Area and footer words in Admin", () => {
  it("start as today's words exactly (R5)", () => {
    expect(SITE_WORD_DEFAULTS.siteAreaMainLabel).toBe("Main service area:");
    expect(SITE_WORD_DEFAULTS.siteAreaMain).toBe("Kiryas Joel");
    expect(SITE_WORD_DEFAULTS.siteAreaMainSub).toBe("Town of Palm Tree, Orange County, NY");
    expect(SITE_WORD_DEFAULTS.siteAreaAlsoTitle).toBe("We also deliver to these nearby towns:");
    expect(SITE_WORD_DEFAULTS.siteAreaTowns.split("\n")).toEqual([...SERVICE_AREA.also]);
    expect(SITE_WORD_DEFAULTS.siteAreaRegion).toBe("Orange County, NY");
    expect(SITE_WORD_DEFAULTS.siteFooterBlurb).toBe(FOOTER_BLURB_DEFAULT);
    expect(siteWordsFrom({}).area).toEqual({ mainLabel: "Main service area:", main: "Kiryas Joel", mainSub: "Town of Palm Tree, Orange County, NY", alsoTitle: "We also deliver to these nearby towns:", towns: [...SERVICE_AREA.also], region: "Orange County, NY" });
  });

  it("each is a customer word in Admin (Owner approval to publish), with a plain explanation (R2/R3)", () => {
    for (const k of NEW) {
      expect(SITE_WORD_KEYS).toContain(k);
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true });
      expect(configExplanation(k)?.what.length, k).toBeGreaterThan(20);
    }
    expect(specFor("siteAreaTowns")).toMatchObject({ type: "list" });
    expect(specFor("siteFooterBlurb")).toMatchObject({ group: "Website: footer" });
  });

  it("towns: one per line, up to 12; Middletown is never shown (CLAUDE.md)", () => {
    expect(checkSiteWords("siteAreaTowns", "Monroe\nChester")).toBeNull();
    expect(checkSiteWords("siteAreaTowns", Array.from({ length: 13 }, (_, i) => `Town ${i}`).join("\n"))).toMatch(/Up to 12/);
    expect(checkSiteWords("siteAreaTowns", "Monroe\nMiddletown")).toMatch(/Middletown/);
    expect(checkSiteWords("siteFooterBlurb", "Rentals in Middletown and more.")).toMatch(/Middletown/);
    expect(checkSiteWords("siteAreaMain", "")).toMatch(/cannot be empty/);
  });

  it("a published change shows on the page and in Google's places", () => {
    const w = siteWordsFrom({ siteAreaTowns: "Monroe\nChester\nGoshen", siteAreaMain: "Kiryas Joel" });
    expect(w.area.towns).toEqual(["Monroe", "Chester", "Goshen"]);
    const c = { serviceArea: { ...SERVICE_AREA, also: w.area.towns }, phoneE164: "+18457777585", words: w } as never;
    const html = renderToStaticMarkup(createElement(ServiceAreaC, { c }));
    expect(html).toContain("Goshen");
    expect(html).not.toContain("Harriman");
    expect(serviceAreaPlaces({ main: "Kiryas Joel", also: w.area.towns })).toEqual(["Kiryas Joel", "Monroe", "Chester", "Goshen"]);
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("serviceAreaPlaces(c.serviceArea)");
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain("also: townsShown(a.towns, st)"); // decided item W7: Middletown only when turned on
  });

  it("the footer shows the published description", () => {
    const c = { logoUrl: null, categories: [], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "x@example.com" };
    expect(renderToStaticMarkup(createElement(SiteFooterView, { c, termsLink: false, blurb: "Party rentals by phone." }))).toContain("Party rentals by phone.");
    expect(renderToStaticMarkup(createElement(SiteFooterView, { c, termsLink: false }))).toContain(FOOTER_BLURB_DEFAULT);
    expect(readFileSync("src/components/site/SiteFooter.tsx", "utf8")).toContain("blurb={c.words.footerBlurb}");
  });
});

describe("item 66: the pay page and the page after paying", () => {
  it("start as today's words exactly; the filled-in parts must stay", () => {
    const p = siteWordsFrom({}).pay;
    expect(p).toEqual({
      reviewTitle: "Review and Pay for Order #{number}",
      button: "Continue to Secure Payment",
      buttonPending: "One Moment…",
      secureLine: "You will pay on our payment provider’s secure page.",
      notWaiting: "This order is not waiting for payment. Questions? Call (845) 777-7585.",
      paidThanks: "Thank You!",
      paidBeingConfirmed: "{order} is being confirmed. You will receive a text as soon as it's done.",
      failedTitle: "Payment Did Not Go Through",
      failedLine: "Please try the link again, or call us at {phone}.",
    });
    expect(checkSiteWords("sitePayReviewTitle", "Pay for your order")).toMatch(/\{number\}/);
    expect(checkSiteWords("sitePaidBeingConfirmed", "Thanks!")).toMatch(/\{order\}/);
    expect(checkSiteWords("sitePaidFailedLine", "Please call us.")).toMatch(/\{phone\}/);
    expect(specFor("sitePayButton")).toMatchObject({ mode: "edit", wording: true, group: "Website: pay page" });
  });
  it("the pages use the published words (filled in), in Title Case where they are headings or buttons", () => {
    const pay = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(pay).toContain('titleCase(payWords.reviewTitle.replace("{number}", String(orderNumber(id))))');
    expect(pay).toContain("{payWords.notWaiting}");
    const paid = readFileSync("src/app/paid/page.tsx", "utf8");
    expect(paid).toContain('pw.failedLine.replace("{phone}", config.hotlineDisplay)');
    expect(paid).toContain('pw.paidBeingConfirmed.replace("{order}"');
    const w = siteWordsFrom({ sitePayButton: "Pay Now Securely" });
    expect(w.pay.button).toBe("Pay Now Securely");
  });
});
