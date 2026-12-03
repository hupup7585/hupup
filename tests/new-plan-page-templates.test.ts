import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PAGE_TEMPLATES, withTemplatePage, type PageTemplate } from "@/lib/page-templates";
import { checkSitePages, sitePages } from "@/lib/site-pages";

/* New plan P1-18 (Website-First p3 3.1; Dec 3, 2026): starting layouts for a new Owner page. */
describe("page templates", () => {
  it("each template makes a valid new page, off and out of the menu, after the pages already there", () => {
    const now = "about | About Us | on | menu\nWe bring the fun.";
    for (const t of Object.keys(PAGE_TEMPLATES) as PageTemplate[]) {
      const next = withTemplatePage(now, t)!;
      expect(checkSitePages(next)).toBeNull();
      const pages = sitePages(next);
      expect(pages[0]).toMatchObject({ slug: "about", on: true });
      expect(pages[1]).toMatchObject({ slug: "new-page-1", on: false, inMenu: false });
    }
    expect(sitePages(withTemplatePage("", "faq")!)[0].blocks.some((b) => b.kind === "faq")).toBe(true);
    expect(sitePages(withTemplatePage("", "picture")!)[0].blocks.some((b) => b.kind === "picture")).toBe(true);
  });
  it("a second new page gets the next name; a full list or a list with a mistake gets none", () => {
    const one = withTemplatePage("", "text")!;
    expect(sitePages(withTemplatePage(one, "text")!).map((p) => p.slug)).toEqual(["new-page-1", "new-page-2"]);
    let full = "";
    for (let i = 0; i < 10; i++) full = withTemplatePage(full, "text")!;
    expect(withTemplatePage(full, "text")).toBeNull();
    expect(withTemplatePage("broken", "text")).toBeNull();
  });
  it("Admin saves it as a draft through the usual Save Draft (Owner only, approval to publish)", () => {
    const src = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    expect(src).toContain("withTemplatePage(current, t)");
    expect(src).toMatch(/data-page-templates[\s\S]{0,600}action=\{saveDraftAction\}/);
  });
});
