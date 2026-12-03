import { describe, expect, it, vi } from "vitest";

/* New plan P1-19 (Website-First p3 rule 9; Dec 3, 2026): the read-only catalog address for the future apps. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { GET } from "@/app/api/v1/catalog/route";
import * as route from "@/app/api/v1/catalog/route";
import { PRIVATE_ITEM_KEYS } from "@/lib/public-catalog";

describe("catalog api v1", () => {
  it("off by default: not available", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteCatalogApiOn).toBe(false);
    const r = await GET();
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "not available" });
  });
  it("on: public fields only, active items in active categories, price only as the website shows it", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [off] = await db.insert(schema.categories).values({ name: "Hidden", ivrDigit: 2, sortOrder: 2, active: false }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 },
      { categoryId: c.id, name: "Old Slide", priceCents: 10000, quantity: 1, active: false, sortOrder: 2 },
      { categoryId: off.id, name: "Secret", priceCents: 5000, quantity: 1, active: true, sortOrder: 1 },
      { categoryId: c.id, name: "Local Slide", description: "Middletown only", priceCents: 5000, quantity: 1, active: true, sortOrder: 3 },
    ]);
    await saveSetting("siteCatalogApiOn" as never, true as never);
    const body = await (await GET()).json();
    expect(body.version).toBe(1);
    expect(body.categories.map((x: { name: string }) => x.name)).toEqual(["Jumping Balloons"]);
    expect(body.items.map((x: { name: string }) => x.name)).toEqual(["Castle"]);
    for (const k of [...PRIVATE_ITEM_KEYS, "priceCents", "spokenName", "ivrDigit"]) {
      expect(body.items[0]).not.toHaveProperty(k);
      expect(body.categories[0]).not.toHaveProperty(k);
    }
    expect(body.items[0].price).toBeNull(); // the website shows no prices by default
    await saveSetting("sitePriceDisplay" as never, "exact" as never);
    expect((await (await GET()).json()).items[0].price).toBe("$200");
    await saveSetting("siteCatalogApiOn" as never, false as never);
  });
  it("read only: GET is the only method", () => {
    expect(Object.keys(route).filter((k) => /^(POST|PUT|PATCH|DELETE)$/.test(k))).toEqual([]);
  });
});
