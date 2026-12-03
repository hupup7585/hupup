import { afterEach, describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): the new website pages rendered for real (in-memory database): category pages (P1-7) and
   item page details (P1-8). One H1 each, only public facts, off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("category and item pages render", () => {
  it("category page: off = not found; on = one H1, its items, no count owned", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true, description: "Bounce houses for every party." }).returning();
    await db.insert(schema.products).values([
      { categoryId: c.id, name: "Castle Bouncer", priceCents: 20000, quantity: 7, active: true, sortOrder: 1 },
      { categoryId: c.id, name: "Old Bouncer", priceCents: 10000, quantity: 1, active: false, sortOrder: 2 },
    ]);
    const mod = await import("@/app/categories/[category]/page");
    await expect(mod.default({ params: Promise.resolve({ category: "jumping-balloons" }) })).rejects.toThrow();
    await saveSetting("siteCategoryPagesOn" as never, true as never);
    const html = renderToStaticMarkup(await mod.default({ params: Promise.resolve({ category: "jumping-balloons" }) }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Castle Bouncer");
    expect(html).not.toContain("Old Bouncer");
    expect(html).toContain("Bounce houses for every party.");
    expect(html).not.toMatch(/\b7 (in stock|owned)\b/);
    const meta = await mod.generateMetadata({ params: Promise.resolve({ category: "jumping-balloons" }) });
    expect(meta.title).toBe("Jumping Balloons | Hup Up Attractions");
    await saveSetting("siteCategoryPagesOn" as never, false as never);
  });
  it("item page: details show only when on and filled", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteItemPagesOn" as never, true as never);
    const Item = (await import("@/app/rentals/[item]/page")).default;
    const before = renderToStaticMarkup(await Item({ params: Promise.resolve({ item: "castle-bouncer" }) }));
    expect(before).not.toContain("data-item-details");
    await saveSetting("siteItemDetailsOn" as never, true as never);
    await saveSetting("siteItemDetails" as never, "Castle Bouncer\ncapacity: Up to 8 children" as never);
    const after = renderToStaticMarkup(await Item({ params: Promise.resolve({ item: "castle-bouncer" }) }));
    expect(after).toContain('data-item-detail="capacity"');
    expect(after).toContain("Up to 8 children");
    expect(after).not.toContain('data-item-detail="power"');
    expect(after.match(/<h1\b/g)).toHaveLength(1);
  });
});
