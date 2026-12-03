import { afterEach, describe, expect, it, vi } from "vitest";

/* New plan, future phase built as switches (Abraham, Dec 3, 2026, 1:39 PM): category page search, sort, view,
   badges and featured items. Off = today's plain list; new words draft (preview site only). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { applyCatalogTools, catalogTools, checkBadges, checkToolWords, parseBadges, parseSort } from "@/lib/catalog-tools";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const items = [
  { id: 1, name: "Castle Bouncer", description: "Big castle", priceCents: 20000 },
  { id: 2, name: "Water Slide", description: "Wet fun slide", priceCents: 30000 },
  { id: 3, name: "Air Hockey", description: "Game table", priceCents: 0 },
];

describe("catalog tools: logic", () => {
  it("Off by default; on the live site only with the Owner's own words", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteCatalogToolsOn, d.siteCatalogToolsWords, d.siteItemBadges]).toEqual([false, "", ""]);
    expect(catalogTools({}, {})).toBeNull();
    expect(catalogTools({ siteCatalogToolsOn: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(catalogTools({ siteCatalogToolsOn: true }, { VERCEL_ENV: "preview" })?.search).toBe("Search this category");
    expect(catalogTools({ siteCatalogToolsOn: true, siteCatalogToolsWords: "search: Find a rental" }, { VERCEL_ENV: "production" })?.search).toBe("Find a rental");
  });
  it("search keeps items with every word; sort by name or price (no price = last); featured first", () => {
    expect(applyCatalogTools(items, { q: "slide wet" }).map((i) => i.id)).toEqual([2]);
    expect(applyCatalogTools(items, { sort: "name" }).map((i) => i.id)).toEqual([3, 1, 2]);
    expect(applyCatalogTools(items, { sort: "price" }).map((i) => i.id)).toEqual([1, 2, 3]);
    expect(applyCatalogTools(items, { badges: parseBadges("water slide | New | featured") }).map((i) => i.id)).toEqual([2, 1, 3]);
    expect(applyCatalogTools(items, {}).map((i) => i.id)).toEqual([1, 2, 3]);
  });
  it("price sort only while prices show; checks refuse bad lines and Middletown", () => {
    expect(parseSort("price", false)).toBe("order");
    expect(parseSort("price", true)).toBe("price");
    expect(checkBadges("Castle Bouncer | New")).toBeNull();
    expect(checkBadges("| New")).toMatch(/item's name/);
    expect(checkBadges("Castle | Middletown special")).toMatch(/Middletown/);
    expect(checkToolWords("search: Find")).toBeNull();
    expect(checkToolWords("color: red")).toMatch(/Names/);
  });
});

describe("catalog tools: the category page", () => {
  it("Off: today's plain list, no form; On (preview): form, badge, featured first, search filters", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Castle Bouncer", priceCents: 20000, quantity: 1, active: true, sortOrder: 1, description: "Big castle" },
      { categoryId: c.id, name: "Princess Bouncer", priceCents: 22000, quantity: 1, active: true, sortOrder: 2, description: "Pink castle" },
    ]);
    await saveSetting("siteCategoryPagesOn" as never, true as never);
    const mod = await import("@/app/categories/[category]/page");
    const page = (sp: Record<string, string>) => mod.default({ params: Promise.resolve({ category: "jumping-balloons" }), searchParams: Promise.resolve(sp) });
    const off = renderToStaticMarkup(await page({ q: "pink" }));
    expect(off).not.toContain("data-catalog-tools");
    expect(off).toContain("Castle Bouncer"); // the search is ignored while Off
    process.env.VERCEL_ENV = "preview";
    await saveSetting("siteCatalogToolsOn" as never, true as never);
    await saveSetting("siteItemBadges" as never, "Princess Bouncer | New | featured" as never);
    const on = renderToStaticMarkup(await page({}));
    expect(on).toContain("data-catalog-tools");
    expect(on.indexOf("Princess Bouncer")).toBeLessThan(on.indexOf("Castle Bouncer"));
    expect(on).toContain("data-item-badge");
    expect(on.match(/<h1\b/g)).toHaveLength(1);
    const found = renderToStaticMarkup(await page({ q: "pink" }));
    expect(found).toContain("Princess Bouncer");
    expect(found).not.toContain(">Castle Bouncer<");
    const none = renderToStaticMarkup(await page({ q: "zebra" }));
    expect(none).toContain("data-catalog-none");
    process.env.VERCEL_ENV = "production";
    expect(renderToStaticMarkup(await page({}))).not.toContain("data-catalog-tools"); // draft words: never on the live site
  });
});
