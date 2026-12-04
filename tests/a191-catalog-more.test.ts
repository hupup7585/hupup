import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026), Admin catalog group A: A191 parent categories, A194 collections, A215 gift card item mark,
   A218 video link, A220 photo focus point and zoom, A224 badge, A236 item list download, A238 Staff Only items left off
   the website. Every switch Off = Catalog and the website exactly as today. Stored in staff_entries (no new table). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import * as M from "@/lib/catalog-more";

const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
const ALL = { catParentsOn: true, catCollectionsOn: true, catGiftCardOn: true, catVideoOn: true, catPhotoCropOn: true, catBadgesOn: true, catExportOn: true, catStaffOnlyOn: true };
let n = 0;
async function setup() {
  n++;
  const [cat] = await db.insert(schema.categories).values({ name: `Slides ${n}`, sortOrder: n } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Wave Slide ${n}`, priceCents: 30000, quantity: 2, active: true, imageUrl: "/api/catalog-photo/catalog/products/1.jpg" } as never).returning();
  const [q] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Staff Slide ${n}`, priceCents: 10000, quantity: 1, active: true } as never).returning();
  return { cat, p, q };
}

describe("catalog more (A191 A194 A215 A218 A220 A224 A236 A238)", () => {
  it("all Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of Object.keys(ALL)) expect(d[k], k).toBe(false);
    expect(M.anyCatalogMoreOn(d)).toBe(false);
  });

  it("item marks: Owner only, checked, saves only the marks whose switch is On, logged", async () => {
    const { p } = await setup();
    await expect(M.saveMarks(p.id, { badge: "New" }, ALL, sec)).rejects.toBeInstanceOf(M.CatalogMoreError);
    await expect(M.saveMarks(p.id, { video: "http://x" }, ALL, owner)).rejects.toThrow(/https/);
    await expect(M.saveMarks(p.id, { badge: "A badge far too long for it" }, ALL, owner)).rejects.toThrow(/20/);
    await expect(M.saveMarks(p.id, { zoom: "50" }, ALL, owner)).rejects.toThrow(/Zoom/);
    await M.saveMarks(p.id, { badge: "Popular", video: "https://youtu.be/abc", giftCard: "1", cropX: "20", cropY: "70", zoom: "150" }, ALL, owner);
    // switches Off: those marks keep what they had
    await M.saveMarks(p.id, { badge: "", video: "" }, { catGiftCardOn: true }, owner);
    const m = (await M.marksFor([p.id])).get(p.id)!;
    expect(m).toMatchObject({ badge: "Popular", video: "https://youtu.be/abc", giftCard: false, cropX: 20, cropY: 70, zoom: 150, staffOnly: false });
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.item_marks"));
    expect(log.length).toBe(2);
  });

  it("A238: Staff Only items are left out of the website lists only while the switch is On", async () => {
    const { q } = await setup();
    await M.saveMarks(q.id, { staffOnly: "1" }, ALL, owner);
    expect((await M.staffOnlyIds({})).size).toBe(0);
    expect((await M.staffOnlyIds(ALL)).has(q.id)).toBe(true);
    const { landingItems } = await import("@/lib/seo-landing");
    expect((await landingItems()).some((i) => i.id === q.id)).toBe(true); // Off: as today
    await saveSetting("catStaffOnlyOn" as never, true as never);
    clearSettingsCache();
    expect((await landingItems()).some((i) => i.id === q.id)).toBe(false);
    await saveSetting("catStaffOnlyOn" as never, false as never);
    clearSettingsCache();
    for (const f of ["src/lib/seo-landing.ts", "src/app/p/[slug]/page.tsx", "src/app/api/v1/catalog/route.ts", "src/lib/online-booking.ts"]) expect(readFileSync(f, "utf8"), f).toContain("catalog-more");
  });

  it("A191: two levels of categories, grouped", async () => {
    const a = await setup();
    const b = await setup();
    const c = await setup();
    await expect(M.setParent(b.cat.id, a.cat.id, sec)).rejects.toThrow(/Owner/);
    await expect(M.setParent(b.cat.id, b.cat.id, owner)).rejects.toThrow(/own parent/);
    expect(await M.setParent(b.cat.id, a.cat.id, owner)).toBe(true);
    expect(await M.setParent(b.cat.id, a.cat.id, owner)).toBe(false);
    await expect(M.setParent(c.cat.id, b.cat.id, owner)).rejects.toThrow(/main category/);
    await expect(M.setParent(a.cat.id, c.cat.id, owner)).rejects.toThrow(/sub-categories/);
    const g = M.groupCategories([a.cat, b.cat, c.cat], await M.categoryParents());
    expect(g.map((x) => [x.main.id, x.subs.map((s) => s.id)])).toEqual([[a.cat.id, [b.cat.id]], [c.cat.id, []]]);
    await M.setParent(b.cat.id, null, owner);
    expect((await M.categoryParents()).has(b.cat.id)).toBe(false);
  });

  it("A194: collections made, changed and removed (kept), and read for the website without Staff Only items", async () => {
    const { p, q } = await setup();
    await M.saveMarks(q.id, { staffOnly: "1" }, ALL, owner);
    const id = await M.saveCollection(null, "Summer Favorites", [p.id, q.id, 999999], owner);
    await expect(M.saveCollection(null, "summer favorites", [], owner)).rejects.toThrow(/already/);
    expect((await M.listCollections()).find((c) => c.id === id)!.productIds).toEqual([p.id, q.id]);
    const w = await M.websiteCatalogExtras(ALL);
    expect(w.collections.find((c) => c.name === "Summer Favorites")!.productIds).toEqual([p.id]);
    expect((await M.websiteCatalogExtras({})).collections).toEqual([]);
    await M.saveCollection(id, "Summer Hits", [p.id], owner);
    await M.removeCollection(id, owner);
    expect((await M.listCollections()).some((c) => c.id === id)).toBe(false);
    const [row] = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id));
    expect(row.status).toBe("removed");
  });

  it("A236: the item list as a spreadsheet file, formula-safe, full photo links; the route is Owner only and logged", async () => {
    const { p } = await setup();
    await db.update(schema.products).set({ name: "=Bad Name" }).where(eq(schema.products.id, p.id));
    const csv = await M.inventoryCsv("https://example.org");
    expect(csv.split("\n")[0]).toContain('"Item Number","Name","Category","Price","Quantity","On","Photo Link"');
    expect(csv).toContain(`"${p.id}","'=Bad Name"`);
    expect(csv).toContain('"300.00","2","Yes","https://example.org/api/catalog-photo/catalog/products/1.jpg"');
    const route = readFileSync("src/app/api/admin/catalog-export/route.ts", "utf8");
    expect(route).toContain('s.role !== "owner"');
    expect(route).toContain("catExportOn");
    expect(route).toContain("logExport");
  });

  it("the page and actions are Owner only and check the switches", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/item-tools/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/catalog/item-tools/more-actions.ts", "utf8");
    expect(page).toContain("anyCatalogMoreOn(st)) notFound()");
    expect(act).toContain('requireStaff(["owner"])');
    for (const k of ["itemMarksOn", "catParentsOn", "catCollectionsOn"]) expect(act).toContain(k);
  });
});
