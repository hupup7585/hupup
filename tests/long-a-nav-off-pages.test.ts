import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { navWithoutOffPages, pageShownFor } from "@/lib/nav-off-pages";
import { NAV_DEFAULT } from "@/lib/site-nav";

/* Website audit (Dec 3, 2026): a menu link to a page that is off is left out until the page shows. */
const prod = { VERCEL_ENV: "production" };
const nav: [string, string][] = [...NAV_DEFAULT.map(([l, h]) => [l, h] as [string, string]), ["Questions", "/faq"], ["Groups", "/contact/organizations#form"]];

describe("menu links to pages that are off", () => {
  it("today's menu is unchanged (no such links)", async () => {
    expect(navWithoutOffPages(NAV_DEFAULT, await pageShownFor({}, prod))).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
  });
  it("a link to the questions page or a form page is left out while it is off", async () => {
    const out = navWithoutOffPages(nav, await pageShownFor({}, prod));
    expect(out.map(([, h]) => h)).not.toContain("/faq");
    expect(out.map(([, h]) => h)).not.toContain("/contact/organizations#form");
    expect(out).toHaveLength(NAV_DEFAULT.length);
  });
  it("comes back when the page shows (on, with its own words on the live site)", async () => {
    const s = { siteFaqOn: true, siteFaq: "Q: Do you deliver?\nA: Yes.", siteFaqWords: "heading | Questions" };
    const shown = await pageShownFor(s, prod);
    expect(shown("/faq")).toBe(true);
  });
  it("outside links, home sections and other pages are kept", () => {
    const shown = () => null;
    const x: [string, string][] = [["A", "https://example.org/faq"], ["B", "/#hours"], ["C", "/privacy"], ["D", "/"]];
    expect(navWithoutOffPages(x, shown)).toEqual(x);
  });
  it("an Owner page link: kept while the page is on, left out while it is off, kept when it moved to a page that is on", async () => {
    const pages = ["party-tips | Party Tips | on | menu", "Book early.", "---", "old | Old | off | no menu", "Closed."].join("\n");
    const shown = await pageShownFor({ sitePages: pages }, prod);
    expect(shown("/p/party-tips")).toBe(true);
    expect(shown("/p/old")).toBe(false);
    const moved = await pageShownFor({ sitePages: pages, sitePageSeoOn: true, sitePageMoves: "tips | party-tips" }, prod);
    expect(moved("/p/tips")).toBe(true);
    expect(shown("/p/nothing")).toBe(false);
  });
  it("is used for the menu on every page", () => {
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain("navWithoutOffPages(");
  });
});
