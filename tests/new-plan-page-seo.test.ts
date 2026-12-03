import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkPageMoves, checkPageSeo, pageMovedTo, pageNoindex, pageSeo } from "@/lib/page-seo";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-17 (Website-First p5 3.3; Dec 3, 2026): search settings per Owner page and moves from old addresses. */
const s = { sitePageSeoOn: true, sitePageSeo: "party-tips | noindex | /photos/castle.jpg\nabout | index | -", sitePageMoves: "tips | party-tips" };

describe("page search settings", () => {
  it("off by default: nothing changes", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).sitePageSeoOn).toBe(false);
    expect(pageSeo({ ...s, sitePageSeoOn: false }, "party-tips")).toBeNull();
    expect(pageMovedTo({ ...s, sitePageSeoOn: false }, "tips")).toBeNull();
  });
  it("on: noindex, sharing picture and moves follow the lists", () => {
    expect(pageSeo(s, "party-tips")).toEqual({ slug: "party-tips", noindex: true, image: "/photos/castle.jpg" });
    expect(pageSeo(s, "about")).toEqual({ slug: "about", noindex: false, image: null });
    expect(pageNoindex(s, "party-tips")).toBe(true);
    expect(pageMovedTo(s, "tips")).toBe("party-tips");
    expect(pageMovedTo(s, "other")).toBeNull();
  });
  it("checks the lists in plain words; circles refused", () => {
    expect(checkPageSeo(s.sitePageSeo)).toBeNull();
    expect(checkPageSeo("a | maybe | -")).toMatch(/index or noindex/);
    expect(checkPageSeo("a | index | javascript:x")).toMatch(/https/);
    expect(checkPageSeo("a | index | //evil.example/x.jpg")).toMatch(/https/);
    expect(checkPageMoves(s.sitePageMoves)).toBeNull();
    expect(checkPageMoves("a | b\nb | a")).toMatch(/circle/);
    expect(checkPageMoves("a | a")).toMatch(/same/);
  });
  it("the page uses them; a noindex page leaves the sitemap; preview stays noindex", () => {
    const page = readFileSync("src/app/p/[slug]/page.tsx", "utf8");
    expect(page).toContain("pageSeo(");
    expect(page).toContain("permanentRedirect(");
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain("pageNoindex(");
  });
});
