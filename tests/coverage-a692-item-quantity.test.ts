import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Coverage A692 (Appendix A p46): show item quantity. Conflict with WF p4 / CA p2 (counts hidden): switch, Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { DRAFT_QUANTITY_LABEL, checkQuantityLabel, ownedCount, quantityLabel } from "@/lib/item-quantity";

describe("A692 item quantity", () => {
  it("Off by default; label draft; live site needs the Owner's label", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteItemQuantityOn, d.siteItemQuantityWords]).toEqual([false, ""]);
    expect(configDef("siteItemQuantityWords")?.wording).toBe(true);
    expect(quantityLabel({}, {})).toBeNull();
    expect(quantityLabel({ siteItemQuantityOn: true }, { VERCEL_ENV: "preview" })).toBe(DRAFT_QUANTITY_LABEL);
    expect(quantityLabel({ siteItemQuantityOn: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(quantityLabel({ siteItemQuantityOn: true, siteItemQuantityWords: "We own" }, { VERCEL_ENV: "production" })).toBe("We own");
    expect(checkQuantityLabel("<b>")).toMatch(/Plain words/);
  });
  it("the count owned, never availability; the page reads it through the library only", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "C", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 1, quantity: 3, active: true, sortOrder: 1 }).returning();
    expect(await ownedCount(p.id)).toBe(3);
    expect(await ownedCount(999999)).toBeNull();
    const page = readFileSync("src/app/rentals/[item]/page.tsx", "utf8");
    expect(page).toContain("iq.ownedCount(item.id)");
    expect(page).not.toContain("schema.products.quantity");
  });
});
