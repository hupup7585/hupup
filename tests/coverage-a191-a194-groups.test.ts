import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Coverage A191 (sub-categories) and A194 (collections), Appendix A p30, as switches (Off = today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { categoryFamily, checkCollections, checkSubCategories, collectionItems, collectionsShown, parseCollections, parseSubCategories } from "@/lib/site-groups";

const cats = [
  { name: "Bounce Houses", slug: "bounce-houses" },
  { name: "Water Slides", slug: "water-slides" },
  { name: "Combo Units", slug: "combo-units" },
  { name: "Laser Tag", slug: "laser-tag" },
];

describe("A191 sub-categories", () => {
  it("Off by default; editable in Admin", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteSubCategoriesOn, d.siteSubCategories, d.siteCollectionsOn, d.siteCollections]).toEqual([false, "", false, ""]);
    for (const k of ["siteSubCategoriesOn", "siteSubCategories", "siteCollectionsOn", "siteCollections"]) expect(configDef(k)?.mode).toBe("edit");
    expect(categoryFamily({ siteSubCategories: "Bounce Houses: Water Slides" }, cats[0], cats)).toEqual({ children: [], parent: null });
  });
  it("checks: one level, no child under two parents, not its own child", () => {
    expect(checkSubCategories("")).toBeNull();
    expect(checkSubCategories("Bounce Houses: Water Slides, Combo Units")).toBeNull();
    expect(checkSubCategories("Bounce Houses Water Slides")).toMatch(/Parent category:/);
    expect(checkSubCategories("Bounce Houses: Bounce Houses")).toMatch(/its own/);
    expect(checkSubCategories("Bounce Houses: Water Slides\nLaser Tag: Water Slides")).toMatch(/two parents/);
    expect(checkSubCategories("Bounce Houses: Water Slides\nWater Slides: Combo Units")).toMatch(/One level only/);
    expect(parseSubCategories("bounce houses: Water Slides").get("bounce houses")).toEqual(["Water Slides"]);
  });
  it("On: a parent links to its sub-categories that have pages; a sub-category links back", () => {
    const s = { siteSubCategoriesOn: true, siteSubCategories: "Bounce Houses: Water Slides, Combo Units, Not A Category" };
    expect(categoryFamily(s, cats[0], cats)).toEqual({ children: [cats[1], cats[2]], parent: null });
    expect(categoryFamily(s, cats[1], cats)).toEqual({ children: [], parent: cats[0] });
    expect(categoryFamily(s, cats[3], cats)).toEqual({ children: [], parent: null });
    const page = readFileSync("src/app/categories/[category]/page.tsx", "utf8");
    expect(page).toContain("data-category-children");
    expect(page).toContain("data-category-parent");
  });
});

describe("A194 collections", () => {
  it("checks and parses", () => {
    expect(checkCollections("")).toBeNull();
    expect(checkCollections("Summer Favorites | summer-favorites | Castle, Slide")).toBeNull();
    expect(checkCollections("Summer Favorites | Summer Favs | Castle")).toMatch(/small letters/);
    expect(checkCollections("Summer Favorites | summer")).toMatch(/one collection per line/);
    expect(checkCollections("A | a | x\nB | a | y")).toMatch(/twice/);
    expect(checkCollections("A <b> | a | x")).toMatch(/Plain words/);
    expect(parseCollections("Summer | summer | Castle, Slide")).toEqual([{ name: "Summer", slug: "summer", items: ["Castle", "Slide"], description: "" }]);
    // audit Dec 4: an optional fourth part is the page's description for Google (the Owner's own words)
    expect(parseCollections("Summer | summer | Castle | Our summer picks.")[0].description).toBe("Our summer picks.");
    expect(checkCollections("Summer | summer | Castle | Our summer picks.")).toBeNull();
    expect(checkCollections(`Summer | summer | Castle | ${"x".repeat(301)}`)).toMatch(/300 characters/);
    expect(checkCollections("Summer | summer | Castle | a | b")).toMatch(/one collection per line/);
    const page = readFileSync("src/app/collections/[slug]/page.tsx", "utf8");
    expect(page).toMatch(/description: cutAtWord\(f\.col\.description\) \|\| null/);
    expect(collectionsShown({ siteCollections: "Summer | summer | Castle" })).toEqual([]);
  });
  it("items in the Owner's order; unknown names left out", () => {
    const items = [{ name: "Castle" }, { name: "Slide" }, { name: "Maze" }];
    expect(collectionItems({ name: "S", slug: "s", items: ["slide", "Nope", "castle"], description: "" }, items)).toEqual([{ name: "Slide" }, { name: "Castle" }]);
  });
  it("On: the page lists the public items; Off or unknown: not found; the sitemap lists it only while on", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1, active: true, sortOrder: 1 },
      { categoryId: c.id, name: "Old Slide", priceCents: 100, quantity: 1, active: false, sortOrder: 2 },
    ]);
    const mod = await import("@/app/collections/[slug]/page");
    const meta = (slug: string) => mod.generateMetadata({ params: Promise.resolve({ slug }) });
    await saveSetting("siteCollections" as never, "Summer Favorites | summer-favorites | Castle, Old Slide" as never);
    expect(String((await meta("summer-favorites")).title)).toMatch(/Page Unavailable/);
    await saveSetting("siteCollectionsOn" as never, true as never);
    expect(String((await meta("summer-favorites")).title)).toMatch(/^Summer Favorites/);
    expect(String((await meta("nope")).title)).toMatch(/Page Unavailable/);
    const sm = readFileSync("src/app/sitemap.ts", "utf8");
    expect(sm).toContain("collectionsShown(");
    await saveSetting("siteCollectionsOn" as never, false as never);
  });
});

describe("A194: an empty collection has no sitemap or menu link (audit Dec 3)", () => {
  it("only collections with a public item count", async () => {
    const { collectionsWithItems } = await import("@/lib/site-groups");
    const s = { siteCollectionsOn: true, siteCollections: "Water Fun | water-fun | Paddle Boat, Water Slide\nGone | gone | Old Castle" };
    const shown = collectionsWithItems(s, [{ name: "Paddle Boat" }]).map((c) => c.name);
    expect(shown).toEqual(["Water Fun"]);
    expect(collectionsWithItems({ ...s, siteCollectionsOn: false }, [{ name: "Paddle Boat" }])).toEqual([]);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain("sg.collectionsWithItems(st,");
    expect(readFileSync("src/lib/nav-off-pages.ts", "utf8")).toContain("collectionsWithItems(s,");
  });
});
