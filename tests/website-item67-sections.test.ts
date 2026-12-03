import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Website plan item 67 (Abraham, Dec 2, 2026): home page sections reorder and on/off, Owner only, in All settings
 * (draft, publish, history, undo, logged). Nothing published = today's page (R5). Locked, with the reason (R7): the top
 * stays first and on (the page's one main heading and Call to Book); Stay Informed stays last.
 * Plus (item 66 follow-up) the two buttons at the top and the yellow band's button are Admin website words.
 */
import { HOME_SECTIONS, HOME_SECTIONS_DEFAULT, checkHomeSections, homeSections } from "@/lib/home-sections";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { SITE_WORD_DEFAULTS, siteWordsFrom } from "@/lib/site-words";

describe("home page sections", () => {
  it("nothing published: today's page, every section on in today's order (R5)", () => {
    expect(homeSections(undefined).map((s) => `${s.key}${s.on ? "" : " off"}`)).toEqual(["top", "rentals", "why", "reviews", "how", "area", "call", "hours", "contact", "stay"]); // + deep check W-10 (reviews: shows nothing until turned on)
    expect(HOME_SECTIONS_DEFAULT.split("\n")).toEqual(HOME_SECTIONS.map((s) => s.key));
  });

  it("reorder and turn off: the page follows the published list", () => {
    const v = "top\nhow\nrentals\nwhy off\narea\ncall\ncontact\nhours\nstay off";
    expect(checkHomeSections(v)).toBeNull();
    expect(homeSections(v)).toEqual([
      { key: "top", on: true },
      { key: "how", on: true },
      { key: "rentals", on: true },
      { key: "reviews", on: true }, // deep check W-10: not in the stored list, so added at its usual place (shows nothing until turned on)
      { key: "why", on: false },
      { key: "area", on: true },
      { key: "call", on: true },
      { key: "contact", on: true },
      { key: "hours", on: true },
      { key: "stay", on: false },
    ]);
  });

  it("a section left out comes back at its usual place, on (a new section never disappears)", () => {
    expect(homeSections("top\nrentals\nhow\narea\ncall\nhours\ncontact\nstay").map((s) => s.key)).toEqual(["top", "rentals", "why", "reviews", "how", "area", "call", "hours", "contact", "stay"]);
  });

  it("locked, and the page says why (R7): top first and on; Stay Informed last; no unknown or repeated names", () => {
    expect(checkHomeSections("rentals\ntop")).toMatch(/top of the page must stay first/);
    expect(checkHomeSections("top off\nrentals")).toMatch(/cannot be turned off/);
    expect(checkHomeSections("top\nstay\nrentals")).toMatch(/Stay Informed stays last/);
    expect(checkHomeSections("top\nblog")).toMatch(/not a section/);
    expect(checkHomeSections("top\nwhy\nwhy")).toMatch(/twice/);
    expect(homeSections("rentals\ntop").map((s) => s.key)[0]).toBe("top"); // a bad value is never used: today's page
  });

  it("Owner setting in All settings (not words), with a plain explanation; the home page renders in that order", () => {
    expect(specFor("siteHomeSections")).toMatchObject({ mode: "edit", type: "list", group: "Website: switches" });
    expect(specFor("siteHomeSections")!.wording).toBeFalsy();
    expect(configExplanation("siteHomeSections")!.what).toMatch(/top stays first and on/);
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain('homeSections((await getSettings())["siteHomeSections" as never])');
    expect(page).toContain('sectionList.filter((x) => x.on && x.key !== "stay").map((x, i, shown) => ('); // WB-37: section breaks between shown sections
    expect(page).toContain('sectionList.some((x) => x.key === "stay" && x.on) && SECTIONS.stay');
    for (const k of HOME_SECTIONS.map((s) => s.key)) expect(page, k).toMatch(new RegExp(`\\n    ${k}: \\(`));
    expect(page.match(/<h1/g)).toHaveLength(1); // still one main heading, in the top section
  });
});

describe("item 66 follow-up: the buttons", () => {
  it("start as today's words; the page shows them in Title Case", () => {
    expect([SITE_WORD_DEFAULTS.siteHeroCallButton, SITE_WORD_DEFAULTS.siteHeroExploreButton, SITE_WORD_DEFAULTS.siteCallBandButton]).toEqual(["Call Now to Book", "Explore Our Rentals", "Call Now to Book"]);
    expect(siteWordsFrom({ siteCallBandButton: "Call Us Now" }).buttons.callBand).toBe("Call Us Now");
    const page = readFileSync("src/app/page.tsx", "utf8");
    for (const s of ["label={titleCase(w.buttons.heroCall)}", "{titleCase(w.buttons.heroExplore)}", "{titleCase(w.buttons.callBand)}"]) expect(page).toContain(s);
    expect(page).not.toContain("Explore Our Rentals\n");
  });
});
