import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan P1-7 (Website-First p3 A-B; Dec 3, 2026): a page per active category, off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { categoryPaths, categorySeo, checkCategorySeo, landingCategories } from "@/lib/category-pages";

describe("category pages", () => {
  it("off by default: no pages in the sitemap", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteCategoryPagesOn).toBe(false);
    expect(await categoryPaths({})).toEqual([]);
  });
  it("each active category gets one page with its own address; a hidden category has none", async () => {
    await db.insert(schema.categories).values([
      { name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true, description: "Bounce houses for every party." },
      { name: "Water Slides", ivrDigit: 2, sortOrder: 2, active: true },
      { name: "Old Stuff", ivrDigit: 3, sortOrder: 3, active: false },
    ]);
    expect((await landingCategories()).map((c) => c.slug)).toEqual(["jumping-balloons", "water-slides"]);
    expect(await categoryPaths({ siteCategoryPagesOn: true })).toEqual(["/categories/jumping-balloons", "/categories/water-slides"]);
  });
  it("its own search title and description, or the catalog's name and description", () => {
    const c = { name: "Jumping Balloons", description: "Bounce houses for every party." };
    expect(categorySeo({}, c)).toEqual({ title: "Jumping Balloons", description: "Bounce houses for every party." });
    expect(categorySeo({ siteCategorySeo: "jumping balloons | Bounce House Rentals | Bounce houses near you" }, c)).toEqual({ title: "Bounce House Rentals", description: "Bounce houses near you" });
    expect(checkCategorySeo("Jumping Balloons | Bounce House Rentals | Bounce houses near you")).toBeNull();
    expect(checkCategorySeo("Jumping Balloons | only two")).toMatch(/category name/);
    expect(checkCategorySeo("A | B | Middletown fun")).toMatch(/Middletown/);
  });
  it("the page has one H1 and reads only public columns; the sitemap lists the pages", () => {
    const page = readFileSync("src/app/categories/[category]/page.tsx", "utf8");
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(readFileSync("src/lib/category-pages.ts", "utf8")).toContain("publicCategoryColumns");
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain("categoryPaths(");
  });
  it("two categories with the same name never show each other's items (long list A)", async () => {
    const [a] = await db.insert(schema.categories).values({ name: "Games", ivrDigit: 4, sortOrder: 4, active: true }).returning();
    const [b] = await db.insert(schema.categories).values({ name: "Games", ivrDigit: 5, sortOrder: 5, active: true }).returning();
    await db.insert(schema.products).values([
      { categoryId: a.id, name: "Ring Toss", priceCents: 5000, quantity: 1, active: true, sortOrder: 1 },
      { categoryId: b.id, name: "Giant Chess", priceCents: 9000, quantity: 1, active: true, sortOrder: 1 },
    ]);
    const { landingItems } = await import("@/lib/seo-landing");
    const items = await landingItems();
    expect(items.filter((i) => i.categoryId === a.id).map((i) => i.name)).toEqual(["Ring Toss"]);
    expect(items.filter((i) => i.categoryId === b.id).map((i) => i.name)).toEqual(["Giant Chess"]);
    expect(readFileSync("src/app/categories/[category]/page.tsx", "utf8")).toContain("(i.categoryId ?? null) === cat.id");
  });
  it("an item whose size or category names Middletown gets no page (never shown on the website)", async () => {
    const [m] = await db.insert(schema.categories).values({ name: "Middletown Specials", ivrDigit: 6, sortOrder: 6, active: true }).returning();
    const [g] = await db.insert(schema.categories).values({ name: "Tables", ivrDigit: 7, sortOrder: 7, active: true }).returning();
    await db.insert(schema.products).values([
      { categoryId: m.id, name: "Popcorn Machine", priceCents: 5000, quantity: 1, active: true, sortOrder: 1 },
      { categoryId: g.id, name: "Long Table", priceCents: 1000, quantity: 1, active: true, sortOrder: 1, dimensions: "Stored in Middletown" },
    ]);
    const { landingItems } = await import("@/lib/seo-landing");
    const names = (await landingItems()).map((i) => i.name);
    expect(names).not.toContain("Popcorn Machine");
    expect(names).not.toContain("Long Table");
  });
});
