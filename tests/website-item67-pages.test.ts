import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

/*
 * Website plan item 67 (part 3, Abraham, Dec 2, 2026): the Owner's own pages, one Admin setting ("sitePages", customer
 * words, draft / approve / history / undo): add, edit, remove, reorder (the order of the blocks), on/off and in the menu
 * or not. Empty = today's website (R5). Pictures are marked "Needs Claude to connect" (R4).
 */
import { checkSitePages, pageDescription, sitePages } from "@/lib/site-pages";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";

const TWO = ["party-tips | Party Tips | on | menu", "Book early for summer Sundays.", "", "We deliver across Orange County.", "---", "winter | Winter Hours | off | no menu", "Closed on Shabbos and Yom Tov."].join("\n");

describe("the Owner's pages", () => {
  it("nothing set: no pages (today's website)", () => {
    expect(sitePages(undefined)).toEqual([]);
    expect(sitePages("")).toEqual([]);
    expect(checkSitePages("")).toBeNull();
  });

  it("blocks become pages, in order, with paragraphs, on/off and menu", () => {
    expect(checkSitePages(TWO)).toBeNull();
    expect(sitePages(TWO).map(({ blocks: _b, ...p }) => p)).toEqual([
      { slug: "party-tips", title: "Party Tips", on: true, inMenu: true, paragraphs: ["Book early for summer Sundays.", "We deliver across Orange County."] },
      { slug: "winter", title: "Winter Hours", on: false, inMenu: false, paragraphs: ["Closed on Shabbos and Yom Tov."] },
    ]);
    expect(pageDescription(sitePages(TWO)[0])).toBe("Book early for summer Sundays. We deliver across Orange County.");
  });

  it("checked in plain words; a bad value shows no pages at all", () => {
    expect(checkSitePages("Party Tips | on | menu\nText")).toMatch(/first line is name \| Title/);
    expect(checkSitePages("Party_Tips | Party Tips | on | menu\nText")).toMatch(/small letters, numbers and dashes/);
    expect(checkSitePages("tips | Tips | maybe | menu\nText")).toMatch(/on or off/);
    expect(checkSitePages("tips | Tips | on | sidebar\nText")).toMatch(/menu or no menu/);
    expect(checkSitePages("tips | Tips | on | menu")).toMatch(/needs its text/);
    expect(checkSitePages("tips | Tips | on | menu\n<b>bold</b>")).toMatch(/Plain words only/);
    expect(checkSitePages("tips | Tips | on | menu\nWe deliver to Middletown.")).toMatch(/Middletown/);
    expect(checkSitePages("a | A | on | menu\nx\n---\na | B | on | menu\ny")).toMatch(/used by two pages/);
    expect(sitePages("tips | Tips | maybe | menu\nText")).toEqual([]);
  });

  it("customer words in Admin with a plain explanation that marks pictures as not yet connected (R4)", () => {
    expect(specFor("sitePages")).toMatchObject({ mode: "edit", wording: true, group: "Website: pages" });
    expect(configExplanation("sitePages")!.what).toMatch(/Needs Claude to connect/);
  });

  it("on pages show at /p/name, off ones are page-unavailable; menu pages join the menu; on pages join the sitemap", () => {
    const route = readFileSync("src/app/p/[slug]/page.tsx", "utf8");
    expect(route).toContain("p.slug === slug && p.on");
    expect(route).toMatch(/if \(!p\) \{[\s\S]{0,300}notFound\(\);/); // new plan P1-17: an old address may move first
    expect(route.match(/<h1/g)).toHaveLength(1);
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain(".filter((p) => p.on && p.inMenu && pageShownNow(s as Record<string, unknown>, p.slug)).map((p) => [p.title, `/p/${p.slug}`]"); // + new plan P1-15 dates
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain(".filter((p) => p.on && pageShownNow(s, p.slug) && !pageNoindex(s, p.slug)).map((p) => `/p/${p.slug}`)");
  });
});

describe("audit: Owner page titles against the search listing's published titles (both ways)", () => {
  it("a page cannot take a title another page has now, and a search title cannot take an Owner page's", async () => {
    vi.resetModules();
    const { saveDraft, publishDraft } = await import("@/lib/config-versions");
    const d = await saveDraft("seoPrivacyTitle", "Our Promise | Hup Up Attractions", null, "test");
    await publishDraft("seoPrivacyTitle", d.id, null, { approveWords: true });
    await expect(saveDraft("sitePages", "promise | Our Promise | on | menu\nSome text.", null, "test")).rejects.toThrow(/its own title: this is the title of the Privacy Policy page/);
    const ok = await saveDraft("sitePages", "tips | Party Tips | on | menu\nBook early.", null, "test");
    await publishDraft("sitePages", ok.id, null, { approveWords: true });
    await expect(saveDraft("seoTermsTitle", "Party Tips | Hup Up Attractions", null, "test")).rejects.toThrow(/your page \/p\/tips/);
  });
});
