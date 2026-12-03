import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-3.3-4 (Dec 3, 2026): Catalog change history with Put Back, behind catalogHistoryOn (default Off).
 * Only price, units owned, on/off (items) and on/off, list order (categories); never a value changed again since. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT FOUND"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { recentCatalogChanges, restoreCatalogChange } from "@/lib/catalog-history";
import { restoreCatalogChangeAction, saveProductAction } from "@/app/admin/(app)/catalog/actions";

let cat = 0;
let item = 0;
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};
const save = (price: string, quantity: number, name = "Slide Ch") => {
  const f = new FormData();
  f.set("id", String(item));
  f.set("name", name);
  f.set("price", price);
  f.set("quantity", String(quantity));
  f.set("categoryId", String(cat));
  f.set("active", "on");
  return run(() => saveProductAction(f));
};
const product = async () => (await db.select().from(schema.products).where(eq(schema.products.id, item)))[0];

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Slides Ch" }).returning())[0].id;
  item = (await db.insert(schema.products).values({ categoryId: cat, name: "Slide Ch", priceCents: 20000, quantity: 2, active: true }).returning())[0].id;
});

describe("WF-3.3-4 Catalog change history", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).catalogHistoryOn).toBe(false));
  it("lists a change and puts back the price and units owned", async () => {
    expect(await save("250.00", 3)).toMatch(/REDIRECT/);
    const [c] = await recentCatalogChanges();
    expect(c).toMatchObject({ entityType: "product", entityId: item, name: "Slide Ch", before: { priceCents: 20000, quantity: 2 }, after: { priceCents: 25000, quantity: 3 } });
    expect(c.restorable.sort()).toEqual(["priceCents", "quantity"]);
    const r = await restoreCatalogChange(c.id, null);
    expect([r.name, [...r.fields].sort()]).toEqual(["Slide Ch", ["Price", "Units Owned"]]);
    expect([(await product()).priceCents, (await product()).quantity]).toEqual([20000, 2]);
    const [back] = await recentCatalogChanges();
    expect(back.action).toBe("catalog.change_restored");
    expect(back.restorable).toEqual([]);
    const prices = await db.select().from(schema.productPrices).where(eq(schema.productPrices.productId, item));
    expect(prices.map((p) => p.priceCents)).toContain(20000);
  });
  it("refuses a value changed again since, a name change and an unknown change", async () => {
    await save("260.00", 2);
    const first = (await recentCatalogChanges())[0].id;
    await save("270.00", 2);
    await expect(restoreCatalogChange(first, null)).rejects.toThrow(/Price changed again since/);
    await save("270.00", 2, "Slide Ch Two");
    const named = (await recentCatalogChanges())[0];
    expect(named.restorable).toEqual([]);
    await expect(restoreCatalogChange(named.id, null)).rejects.toThrow(/Change it with Edit/);
    await expect(restoreCatalogChange(999999, null)).rejects.toThrow(/not on the list/);
  });
  it("the button is refused while the switch is off and works while it is on", async () => {
    await save("280.00", 2, "Slide Ch Two");
    const id = (await recentCatalogChanges())[0].id;
    const f = new FormData();
    f.set("changeId", String(id));
    expect(await run(() => restoreCatalogChangeAction(f))).toMatch(/turned off in Settings/);
    await saveSetting("catalogHistoryOn" as never, true as never);
    try {
      expect(await run(() => restoreCatalogChangeAction(f))).toMatch(/ok=Put back on Slide Ch Two: Price\./);
      expect((await product()).priceCents).toBe(27000);
    } finally {
      await saveSetting("catalogHistoryOn" as never, false as never);
    }
  });
  it("Catalog shows the list only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain("const changes = historyOn ? await chMod.recentCatalogChanges().catch(() => []) : [];");
    expect(page).toContain("{historyOn && (");
  });
  it("audit: an item in Garbage is not changed by Put Back", async () => {
    await save("290.00", 2, "Slide Ch Two");
    const id = (await recentCatalogChanges())[0].id;
    await db.update(schema.products).set({ trashedAt: new Date() }).where(eq(schema.products.id, item));
    try {
      await expect(restoreCatalogChange(id, null)).rejects.toThrow(/in Garbage/);
      expect((await product()).priceCents).toBe(29000);
    } finally {
      await db.update(schema.products).set({ trashedAt: null }).where(eq(schema.products.id, item));
    }
  });
  it("audit: Put Back flags recordings that speak the price, as Save Item does", () => {
    const lib = readFileSync("src/lib/catalog-history.ts", "utf8");
    expect(lib).toContain('linkedValueChanged(`product:${cat.name}:${now.sizeOrder ?? ""}`');
  });
});
