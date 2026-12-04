import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan, future phase as a switch (Abraham, Dec 3, 2026, 1:39 PM): a blog page listing the Owner's own pages
   marked as posts. Off; page words draft (preview only). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { blogDate, blogPage, checkBlogPosts, parseBlogPosts } from "@/lib/site-blog";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const pages = ["summer-ideas | Summer Party Ideas | on | no menu", "Water slides keep everyone cool.", "---", "old-news | Old News | off | no menu", "Hidden.", "---", "chanukah | Chanukah Parties | on | no menu", "Book early for Chanukah."].join("\n");
const now = new Date("2026-12-03T17:00:00Z");
const preview = { VERCEL_ENV: "preview" };

describe("blog", () => {
  it("Off by default: no page", async () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteBlogOn, d.siteBlogPosts, d.siteBlogWords]).toEqual([false, "", ""]);
    expect(await blogPage({ sitePages: pages, siteBlogPosts: "summer-ideas | 2026-11-01" }, preview, now)).toBeNull();
  });
  it("On: posts whose page is on and whose date has come, newest first", async () => {
    const s = { siteBlogOn: true, sitePages: pages, siteBlogPosts: "summer-ideas | 2026-11-01\nold-news | 2026-11-20\nchanukah | 2026-12-01\nfuture | 2026-12-01" };
    const p = await blogPage(s, preview, now);
    expect(p!.posts.map((x) => x.slug)).toEqual(["chanukah", "summer-ideas"]);
    expect(p!.posts[0]).toMatchObject({ title: "Chanukah Parties", excerpt: "Book early for Chanukah." });
    expect(await blogPage({ ...s, siteBlogPosts: "chanukah | 2026-12-10" }, preview, now)).toBeNull(); // a future date waits
    expect(await blogPage(s, { VERCEL_ENV: "production" }, now)).toBeNull(); // draft page words: not on the live site
    expect((await blogPage({ ...s, siteBlogWords: "heading: Party Ideas" }, { VERCEL_ENV: "production" }, now))?.words.heading).toBe("Party Ideas");
    expect(blogDate("2026-12-03")).toBe("December 3, 2026");
  });
  it("checks", () => {
    expect(checkBlogPosts("summer-ideas | 2026-12-03")).toBeNull();
    expect(checkBlogPosts("Summer Ideas | 2026-12-03")).toMatch(/small letters/);
    expect(checkBlogPosts("a | 2026-13-40")).toMatch(/year-month-day/);
    expect(checkBlogPosts("a | 2026-12-01\na | 2026-12-02")).toMatch(/twice/);
    expect(parseBlogPosts("a | 2026-12-01\na | 2026-12-02\nb | 2026-12-02")).toEqual([{ slug: "a", date: "2026-12-01" }, { slug: "b", date: "2026-12-02" }]); // audit Dec 4
  });
  it("the page renders with one H1 and links to each post; sitemap and menu know it", async () => {
    process.env.VERCEL_ENV = "preview";
    await saveSetting("sitePages" as never, pages as never);
    await saveSetting("siteBlogOn" as never, true as never);
    await saveSetting("siteBlogPosts" as never, "summer-ideas | 2026-11-01" as never);
    const mod = await import("@/app/blog/page");
    const html = renderToStaticMarkup(await mod.default());
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('href="/p/summer-ideas"');
    expect(html).toContain("Party Ideas and News");
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain('"/blog"');
    expect(readFileSync("src/lib/nav-off-pages.ts", "utf8")).toContain('if (path === "/blog") return blog;');
  });
});
