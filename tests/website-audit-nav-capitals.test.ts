import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkNav, NAV_DEFAULT, NAV_DEFAULT_TEXT } from "@/lib/site-nav";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooterView from "@/components/site/SiteFooterView";

/*
 * Website deep audit (Dec 2, 2026): menu link names typed in Admin show in Title Case (the capitals style guide:
 * only the capitals change, never the words), and the same address twice is refused in plain words.
 */
describe("menu links: capitals and repeats", () => {
  it("today's menu is unchanged and still passes the check", () => {
    expect(checkNav(NAV_DEFAULT_TEXT)).toBeNull();
    const html = renderToStaticMarkup(createElement(SiteHeader, { logoUrl: null, phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585" }));
    for (const [label] of NAV_DEFAULT) expect(html).toContain(`>${label}<`);
  });

  it("a name typed in small letters shows in Title Case in the header and footer", () => {
    const nav = [["our party tips", "/p/tips"]] as const;
    const head = renderToStaticMarkup(createElement(SiteHeader, { logoUrl: null, phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", nav }));
    expect(head).toContain(">Our Party Tips<");
    const c = { logoUrl: null, categories: [], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "x@example.com" };
    const foot = renderToStaticMarkup(createElement(SiteFooterView, { c: c as never, termsLink: false, nav }));
    expect(foot).toContain(">Our Party Tips<");
  });

  it("the same address twice is refused", () => {
    expect(checkNav("Home | /#top\nStart | /#top")).toMatch(/used twice/);
  });
});

describe("the sitemap refreshes with Admin", () => {
  it("is rebuilt at least hourly (Owner pages and the Terms switch)", async () => {
    expect((await import("@/app/sitemap")).revalidate).toBe(3600);
  });
});

describe("legal page headings typed in Admin", () => {
  it("show in Title Case; paragraphs stay as typed", async () => {
    const LegalText = (await import("@/components/site/LegalText")).default;
    const html = renderToStaticMarkup(createElement(LegalText, { blocks: [{ heading: "how we use your information" }, { paragraph: "we keep it safe." }] }));
    expect(html).toContain("<h2>How We Use Your Information</h2>");
    expect(html).toContain("<p>we keep it safe.</p>");
  });
});

describe("Owner menu pages added to the menu", () => {
  it("are added after the links, never twice, and the menu stays at 8", async () => {
    const { withOwnerPages, NAV_MAX_LINKS } = await import("@/lib/site-nav");
    const pages: [string, string][] = Array.from({ length: 10 }, (_, i) => [`Page ${i}`, `/p/page-${i}`]);
    const out = withOwnerPages(NAV_DEFAULT, pages);
    expect(out.length).toBe(NAV_MAX_LINKS);
    expect(out.slice(0, NAV_DEFAULT.length)).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
    expect(withOwnerPages([["Tips", "/p/tips"]], [["Tips", "/p/tips"]])).toEqual([["Tips", "/p/tips"]]);
    expect(withOwnerPages(NAV_DEFAULT, [])).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
  });
});

describe("menu links to hidden home sections", () => {
  it("are left out while the section is off; nothing changes with every section on", async () => {
    const { navWithoutHidden, HOME_SECTIONS_DEFAULT } = await import("@/lib/home-sections");
    expect(navWithoutHidden(NAV_DEFAULT, HOME_SECTIONS_DEFAULT)).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
    expect(navWithoutHidden(NAV_DEFAULT, undefined)).toEqual(NAV_DEFAULT.map(([l, h]) => [l, h]));
    const hoursOff = HOME_SECTIONS_DEFAULT.replace(/^hours$/m, "hours off");
    const out = navWithoutHidden(NAV_DEFAULT, hoursOff);
    expect(out.map(([, h]) => h)).not.toContain("/#hours");
    expect(out).toHaveLength(NAV_DEFAULT.length - 1);
    expect(navWithoutHidden([["Tips", "/p/tips"], ["Hours", "/#hours"]], hoursOff)).toEqual([["Tips", "/p/tips"]]);
  });
});

describe("the footer's Rentals links while Our Rentals is off", () => {
  it("show with Our Rentals on (today) and are left out while it is off", () => {
    const c = { logoUrl: null, categories: [{ id: 1, slug: "jumping-balloons", name: "Jumping Balloons" }], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "x@example.com" };
    expect(renderToStaticMarkup(createElement(SiteFooterView, { c: c as never, termsLink: false }))).toContain('href="/#jumping-balloons"');
    const off = renderToStaticMarkup(createElement(SiteFooterView, { c: c as never, termsLink: false, rentalsLinks: false }));
    expect(off).not.toContain("/#jumping-balloons");
    expect(off).toContain("(845) 777-7585");
  });
});
