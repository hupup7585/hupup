import { describe, expect, it, vi } from "vitest";

/* Coverage A238 (Appendix A p31): wholesale or private items kept off the website by an Admin list (empty = today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { landingItems } from "@/lib/seo-landing";
import { GET as catalog } from "@/app/api/v1/catalog/route";
import { checkHiddenItems, shownOnWebsite } from "@/lib/website-hidden-items";

describe("A238 items kept off the website", () => {
  it("empty by default (every active item shows); editable in Admin; checked", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteHiddenItems).toBe("");
    expect(configDef("siteHiddenItems")?.mode).toBe("edit");
    expect(shownOnWebsite({}, "Castle")).toBe(true);
    expect(shownOnWebsite({ siteHiddenItems: "castle\n" }, "Castle ")).toBe(false);
    expect(checkHiddenItems("Castle\nWholesale Tent")).toBeNull();
    expect(checkHiddenItems("Castle | x")).toMatch(/names only/);
  });
  it("a listed item leaves the website pages and the catalog address; the others keep their addresses", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Tents", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Party Tent", priceCents: 1000, quantity: 1, active: true, sortOrder: 1 },
      { categoryId: c.id, name: "Party Tent", priceCents: 1000, quantity: 1, active: true, sortOrder: 2 },
      { categoryId: c.id, name: "Wholesale Tent", priceCents: 1000, quantity: 1, active: true, sortOrder: 3 },
    ]);
    const before = (await landingItems()).map((i) => i.slug);
    expect(before).toHaveLength(3);
    await saveSetting("siteHiddenItems" as never, "wholesale tent" as never);
    const after = (await landingItems()).map((i) => i.slug);
    expect(after).toEqual(before.slice(0, 2)); // the others keep their exact addresses
    await saveSetting("siteCatalogApiOn" as never, true as never);
    const body = await (await catalog()).json();
    expect(body.items.map((i: { name: string }) => i.name)).not.toContain("Wholesale Tent");
    expect(body.items).toHaveLength(2);
  });
});
