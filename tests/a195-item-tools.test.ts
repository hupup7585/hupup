import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin items: A195 A198 A216 A222 A232 A233 A234 A771 CR-4-6 CR-5.4-1.
   Every switch Off = Catalog as today. Copies and imports start turned off; prices never change in bulk. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as T from "@/lib/item-tools";

const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
let n = 0;
async function setup() {
  n++;
  const [cat] = await db.insert(schema.categories).values({ name: `Slides ${n}`, slug: `sl-${n}-${Math.random()}` } as never).returning();
  const [cat2] = await db.insert(schema.categories).values({ name: `Games ${n}`, slug: `gm-${n}-${Math.random()}` } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Wave Slide ${n}`, priceCents: 30000, quantity: 2, active: true } as never).returning();
  return { cat, cat2, p };
}

describe("item tools", () => {
  it("all Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["itemExtrasOn", "itemDuplicateOn", "itemImportOn", "itemBulkOn", "itemTotalsOn"]) expect(d[k], k).toBe(false);
    expect(T.anyItemToolsOn(d)).toBe(false);
  });
  it("staff details: Owner only, checked, own fields, inspection lines, logged", async () => {
    const { p } = await setup();
    const st = { itemFieldList: "Blower Size\nShelf" };
    await expect(T.saveExtras(p.id, { tags: "x" }, st, sec)).rejects.toBeInstanceOf(T.ItemToolError);
    await expect(T.saveExtras(p.id, { staffPhotoUrl: "http://x" }, st, owner)).rejects.toThrow(/https/);
    await expect(T.saveExtras(p.id, { weightLbs: "heavy" }, st, owner)).rejects.toThrow(/Weight/);
    await T.saveExtras(p.id, { tags: "Water, Big, Water", weightLbs: "250", minAge: "5", "field:Blower Size": "1.5 HP", "field:Other": "x", inspection: "Seams\n\nStakes", salesOnly: "1", staffPhotoUrl: "https://example.com/a.jpg" }, st, owner);
    const e = (await T.extrasFor([p.id])).get(p.id)!;
    expect([e.tags, e.weightLbs, e.minAge, e.custom, e.salesOnly, e.staffPhotoUrl]).toEqual([["Water", "Big"], 250, 5, { "Blower Size": "1.5 HP" }, true, "https://example.com/a.jpg"]);
    expect(T.inspectionLines(e)).toEqual(["Seams", "Stakes"]);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.item_extras"))).length).toBeGreaterThan(0);
  });
  it("duplicate starts turned off with the same details", async () => {
    const { p } = await setup();
    await T.saveExtras(p.id, { tags: "Dry" }, {}, owner);
    const id = await T.duplicateItem(p.id, owner);
    const [c] = await db.select().from(schema.products).where(eq(schema.products.id, id));
    expect([c.name, c.active, c.priceCents, c.quantity]).toEqual([`${p.name} (Copy)`, false, 30000, 2]);
    expect((await T.extrasFor([id])).get(id)?.tags).toEqual(["Dry"]);
    await expect(T.duplicateItem(p.id, sec)).rejects.toBeInstanceOf(T.ItemToolError);
  });
  it("import: all or nothing, each turned off", async () => {
    const { cat } = await setup();
    const bad = `Name,Category,Price,Quantity\nA,${cat.name},10,1\nB,Nope,10,1`;
    await expect(T.importItems(bad, owner)).rejects.toThrow(/Line 3/);
    const ids = await T.importItems(`Popcorn\t${cat.name}\t$75.00\t2\nCotton Candy,${cat.name},65,1`, owner);
    const rows = await db.select().from(schema.products).where(inArray(schema.products.id, ids));
    expect(rows.map((r) => [r.name, r.priceCents, r.quantity, r.active])).toEqual([["Popcorn", 7500, 2, false], ["Cotton Candy", 6500, 1, false]]);
  });
  it("bulk: category, turn off, tag; never prices; totals add up", async () => {
    const { p, cat2 } = await setup();
    expect(await T.bulkEdit([p.id], "category", String(cat2.id), owner)).toBe(1);
    await T.bulkEdit([p.id], "tag", "Summer", owner);
    await T.bulkEdit([p.id], "off", "", owner);
    const [after] = await db.select().from(schema.products).where(eq(schema.products.id, p.id));
    expect([after.categoryId, after.active, after.priceCents]).toEqual([cat2.id, false, 30000]);
    expect((await T.extrasFor([p.id])).get(p.id)?.tags).toContain("Summer");
    await expect(T.bulkEdit([p.id], "price", "10", owner)).rejects.toBeInstanceOf(T.ItemToolError);
    await expect(T.bulkEdit([], "off", "", owner)).rejects.toBeInstanceOf(T.ItemToolError);
    expect(T.totals([{ quantity: 2, priceCents: 1000, active: true }, { quantity: 3, priceCents: 500, active: false }])).toEqual({ items: 2, on: 1, units: 5, valueCents: 3500 });
  });
  it("wired: page not found while all Off, Owner only; pull sheet uses the staff photo only while on", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/item-tools/page.tsx", "utf8");
    expect(page).toContain('await requireStaff(["owner"])');
    expect(page).toContain("if (!L.anyItemToolsOn(st) && !M.anyCatalogMoreOn(st)) notFound();"); // A191 to A238 open it too (src/lib/catalog-more.ts)
    expect(readFileSync("src/lib/pull-sheet.ts", "utf8")).toContain("IT.itemExtrasOn(st) ? await IT.extrasFor");
  });
});
