import { describe, expect, it, vi } from "vitest";

/* Deep check W-08 (Dec 2, 2026): item pages and town pages, Off by default; never Middletown; unique titles; one H1. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { saveSetting, getSettings } from "@/lib/settings";
import { checkLandingTemplate, itemTitle, landingItems, landingPaths, landingTowns, townTitle } from "@/lib/seo-landing";

const S = async () => (await getSettings()) as Record<string, unknown>;

describe("W-08: item and town pages", () => {
  it("Off (default): no pages and nothing in the sitemap", async () => {
    expect(await landingPaths(await S())).toEqual([]);
    const Page = (await import("@/app/areas/[town]/page")).default;
    await expect(Page({ params: Promise.resolve({ town: "monroe" }) })).rejects.toThrow();
  });

  it("towns: the main area and the Service Area towns, combined names split, never Middletown", () => {
    const t = landingTowns({ main: "Kiryas Joel", towns: ["Monroe", "Woodbury and Highland Mills", "Middletown", "Monroe"] });
    expect(t.map((x) => x.name)).toEqual(["Kiryas Joel", "Monroe", "Woodbury", "Highland Mills"]);
    expect(checkLandingTemplate("Bounce House Rental in Middletown", "{town}", 60)).toMatch(/Kiryas|town|Middletown/);
    expect(checkLandingTemplate("Rental in town", "{town}", 60)).toMatch(/Keep \{town\}/);
  });

  it("On: unique titles for every item and town; the sitemap lists them; one H1 per page", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Castle Bouncer", priceCents: 20000 },
      { categoryId: c.id, name: "Castle Bouncer", priceCents: 22000 },
      { categoryId: c.id, name: "Water Slide", priceCents: 30000 },
    ]);
    await saveSetting("siteItemPagesOn" as never, true as never);
    await saveSetting("siteTownPagesOn" as never, true as never);
    const s = await S();
    const items = await landingItems();
    const titles = [...items.map((i) => itemTitle(s, i.name) + i.slug), ...landingTowns({ main: "Kiryas Joel", towns: ["Monroe"] }).map((t) => townTitle(s, t.name))];
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(items.map((i) => i.slug)).size).toBe(items.length); // two items with one name get different addresses
    const paths = await landingPaths(s);
    expect(paths).toContain("/rentals/water-slide");
    expect(paths).toContain("/areas/kiryas-joel");
    expect(paths.join(" ")).not.toMatch(/middletown/i);
    const Town = (await import("@/app/areas/[town]/page")).default;
    const html = renderToStaticMarkup(await Town({ params: Promise.resolve({ town: "monroe" }) }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Bounce House Rental in Monroe, NY");
    expect(html).not.toMatch(/middletown/i);
    const Item = (await import("@/app/rentals/[item]/page")).default;
    const ih = renderToStaticMarkup(await Item({ params: Promise.resolve({ item: "water-slide" }) }));
    expect(ih.match(/<h1\b/g)).toHaveLength(1);
    expect(ih).not.toContain("data-item-price");
    const meta = await (await import("@/app/rentals/[item]/page")).generateMetadata({ params: Promise.resolve({ item: "water-slide" }) });
    expect(meta.title).toBe("Water Slide Rental in Kiryas Joel, NY | Hup Up Attractions");
  });
});
