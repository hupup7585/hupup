import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Website plan item 67 (part 2, Abraham, Dec 2, 2026): the menu links (top of every page and the footer's first column)
 * as an Admin list: add, edit, remove, reorder by lines "name | address"; customer words (Owner's approval), history and
 * undo. Today's links are the start (R5). Locked (R7): the footer's Privacy Policy, SMS Terms and Text Updates stay.
 */
import { NAV_DEFAULT, NAV_DEFAULT_TEXT, checkNav, navLinks } from "@/lib/site-nav";
import { SITE_WORD_DEFAULTS, checkSiteWords, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooterView from "@/components/site/SiteFooterView";

const c = { logoUrl: null, categories: [], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "x@example.com" };

describe("menu links", () => {
  it("start as today's six links (R5)", () => {
    expect(SITE_WORD_DEFAULTS.siteNavLinks).toBe(NAV_DEFAULT_TEXT);
    expect(siteWordsFrom({}).nav).toEqual([
      ["Home", "/#top"],
      ["Our Rentals", "/#rentals"],
      ["How It Works", "/#how-it-works"],
      ["Service Area", "/#service-area"],
      ["Hours", "/#hours"],
      ["Contact Us", "/#contact"],
    ]);
  });

  it("add, remove and reorder by lines; the header and the footer follow", () => {
    const v = "Our Rentals | /#rentals\nHome | /#top\nText Updates | /text-alerts";
    expect(checkSiteWords("siteNavLinks", v)).toBeNull();
    const nav = siteWordsFrom({ siteNavLinks: v }).nav;
    expect(nav).toEqual([["Our Rentals", "/#rentals"], ["Home", "/#top"], ["Text Updates", "/text-alerts"]]);
    const head = renderToStaticMarkup(createElement(SiteHeader, { logoUrl: null, phoneDisplay: c.phoneDisplay, phoneE164: c.phoneE164, nav }));
    expect(head.indexOf(">Our Rentals<")).toBeLessThan(head.indexOf(">Home<"));
    expect(head).toContain('href="/text-alerts"');
    expect(head).not.toContain(">How It Works<");
    const foot = renderToStaticMarkup(createElement(SiteFooterView, { c, termsLink: false, nav }));
    expect(foot).toContain('href="/text-alerts"');
    expect(foot).not.toContain(">Service Area<");
  });

  it("checked: name and address, a page of this site or https, up to 8; a bad list is never used", () => {
    expect(checkNav("Home")).toMatch(/write the name, then \|/);
    expect(checkNav("| /#top")).toMatch(/needs a name/);
    expect(checkNav("Home | javascript:alert(1)")).toMatch(/use a page of this website/);
    expect(checkNav("Home | http://example.com")).toMatch(/use a page of this website/);
    expect(checkNav("Blog | https://example.com/blog")).toBeNull();
    expect(checkNav(Array.from({ length: 9 }, (_, i) => `L${i} | /#top`).join("\n"))).toMatch(/Up to 8/);
    expect(navLinks("Home")).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
  });

  it("customer words in Admin (group Website: menu links, a list); every page passes the published links", () => {
    expect(specFor("siteNavLinks")).toMatchObject({ mode: "edit", wording: true, type: "list", group: "Website: menu links" });
    for (const f of ["src/app/page.tsx", "src/app/text-alerts/page.tsx", "src/components/site/LegalPage.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("nav={c.words.nav}");
    expect(readFileSync("src/components/site/SiteFooter.tsx", "utf8")).toContain("nav={c.words.nav}");
  });

  it("locked (R7): the legal links stay in the footer whatever the menu says", () => {
    const foot = renderToStaticMarkup(createElement(SiteFooterView, { c, termsLink: false, nav: [["Home", "/#top"]] }));
    for (const h of ['href="/privacy"', 'href="/sms-terms"', 'href="/text-alerts"']) expect(foot).toContain(h);
  });
});
