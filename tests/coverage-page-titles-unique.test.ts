import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";
import { DRAFT_BLOG_WORDS } from "@/lib/site-blog";
import { DRAFT_PORTFOLIO_WORDS } from "@/lib/site-portfolio";
import { titleCase } from "@/lib/title-case";

/* The blog, collection and past events pages take their titles from Admin words or names (Dec 3, 2026): their starting
   titles differ from each other and from every fixed page title, and each page sets its own title and canonical address. */
describe("Admin-titled pages: own titles", () => {
  it("starting titles are unique", () => {
    const titles = [DRAFT_BLOG_WORDS.heading, DRAFT_PORTFOLIO_WORDS.heading].map((h) => `${titleCase(h)} | Hup Up Attractions`);
    expect(new Set(titles).size).toBe(titles.length);
    for (const t of titles) expect(Object.values(FIXED_PAGE_TITLES)).not.toContain(t);
  });
  it("each page builds its own title and canonical address", () => {
    for (const [f, canon] of [["src/app/blog/page.tsx", '"/blog"'], ["src/app/past-events/page.tsx", '"/past-events"'], ["src/app/collections/[slug]/page.tsx", "`/collections/${f.col.slug}`"]] as const) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("export async function generateMetadata");
      expect(src, f).toContain(`canonical: ${canon}`);
      expect(src.match(/<h1/g), f).toHaveLength(1);
    }
  });
});
