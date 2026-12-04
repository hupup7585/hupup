import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { DRAFT_PORTFOLIO_WORDS, checkPortfolio, checkPortfolioWords, parsePortfolio, portfolioPage } from "@/lib/site-portfolio";
import { pageShownFor } from "@/lib/nav-off-pages";

/* Coverage A693 (Appendix A p46): portfolio of past events, as a switch (Off = no page, today); title and intro draft. */
const prod = { VERCEL_ENV: "production" };
const photos = "/api/catalog-photo/catalog/products/1-a.jpg | Bar mitzvah in Monroe\nhttps://example.com/p.jpg | School fun day";

describe("A693 past events page", () => {
  it("Off by default; editable; the words are customer wording (draft)", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.sitePortfolioOn, d.sitePortfolio, d.sitePortfolioWords]).toEqual([false, "", ""]);
    for (const k of ["sitePortfolioOn", "sitePortfolio", "sitePortfolioWords"]) expect(configDef(k)?.mode).toBe("edit");
    expect(configDef("sitePortfolioWords")?.wording).toBe(true);
    expect(portfolioPage({ sitePortfolio: photos }, {})).toBeNull();
  });
  it("checks the photos and words", () => {
    expect(checkPortfolio(photos)).toBeNull();
    expect(checkPortfolio("http://x.com/a.jpg | A")).toMatch(/https/);
    expect(checkPortfolio("javascript:alert(1) | A")).toMatch(/https/);
    expect(checkPortfolio("/api/media/a.jpg")).toMatch(/photo link \| caption/);
    expect(parsePortfolio(photos)).toHaveLength(2);
    expect(checkPortfolioWords("heading: Our Events")).toBeNull();
    expect(checkPortfolioWords("title: x")).toMatch(/Names/);
  });
  it("preview: draft words; live site: only with the Owner's words; never without photos", () => {
    expect(portfolioPage({ sitePortfolioOn: true, sitePortfolio: photos }, { VERCEL_ENV: "preview" })?.words).toEqual(DRAFT_PORTFOLIO_WORDS);
    expect(portfolioPage({ sitePortfolioOn: true, sitePortfolio: photos }, prod)).toBeNull();
    expect(portfolioPage({ sitePortfolioOn: true, sitePortfolio: photos, sitePortfolioWords: "heading: Our Events\nintro: Some photos." }, prod)?.words.heading).toBe("Our Events");
    expect(portfolioPage({ sitePortfolioOn: true, sitePortfolio: "", sitePortfolioWords: "heading: A\nintro: B" }, prod)).toBeNull();
  });
  it("one H1; a menu link to it hides while it is off; the sitemap lists it only with the Owner's words", async () => {
    const page = readFileSync("src/app/past-events/page.tsx", "utf8");
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(page).toContain("alt={p.caption}");
    expect((await pageShownFor({}, {}))("/past-events")).toBe(false);
    expect((await pageShownFor({}, {}))("/collections/summer")).toBe(false);
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toMatch(/portfolioPage\(st\) && String\(st.sitePortfolioWords \?\? ""\)\.trim\(\) \? \["\/past-events"\]/); // audit Dec 4: each sitemap part guarded on its own
  });
});
