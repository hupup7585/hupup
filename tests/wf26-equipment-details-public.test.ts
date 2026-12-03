import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan WF-26 (Website-First p6 §5, plan item 36): "A blower requirement saved as internal never appears on the
 * website." Migration 0176 (products.details_public), switch equipmentDetailsPublicOn (Off = today: no equipment detail
 * on the website). A detail is internal unless the Owner ticks Show on Website for it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { equipmentDetailsPublicOn, publicDetailRows, publicEquipmentRows, publicFieldsFromForm } from "@/lib/equipment-details-public";
import { PRIVATE_ITEM_KEYS, PUBLIC_ITEM_KEYS } from "@/lib/public-catalog";

const FIELDS = "Bounce Houses: Capacity, Blower, Anchoring";
const both = { equipmentDetailsOn: true, equipmentDetailsPublicOn: true, equipmentDetailFields: FIELDS };

async function castle(detailsPublic: string[]) {
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce Houses" }).returning();
  const [p] = await db
    .insert(schema.products)
    .values({ categoryId: cat.id, name: `Castle ${Math.random()}`, priceCents: 10000, details: { Capacity: "Up to 8 children", Blower: "Needs one 1.5 HP blower", Anchoring: "Stakes or sandbags" }, detailsPublic })
    .returning();
  return p.id;
}

describe("WF-26: internal equipment details never reach the website", () => {
  it("Off by default; new items start with every detail internal", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).equipmentDetailsPublicOn).toBe(false);
    const [cat] = await db.insert(schema.categories).values({ name: "Mazes" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Maze", priceCents: 1000 }).returning();
    expect(p.detailsPublic).toEqual([]);
  });

  it("a blower requirement saved as internal never appears, with both switches on", async () => {
    const id = await castle(["Capacity"]);
    const rows = await publicEquipmentRows(id, "Bounce Houses", both);
    expect(rows).toEqual([{ label: "Capacity", text: "Up to 8 children" }]);
    expect(JSON.stringify(rows)).not.toMatch(/blower|anchoring|stakes/i);
  });

  it("nothing ticked: nothing public (every item today)", async () => {
    const id = await castle([]);
    expect(await publicEquipmentRows(id, "Bounce Houses", both)).toEqual([]);
  });

  it("switch Off (or the equipment details switch Off): nothing on the website, even a ticked detail", async () => {
    const id = await castle(["Capacity", "Blower"]);
    expect(await publicEquipmentRows(id, "Bounce Houses", { ...both, equipmentDetailsPublicOn: false })).toEqual([]);
    expect(await publicEquipmentRows(id, "Bounce Houses", { ...both, equipmentDetailsOn: false })).toEqual([]);
    expect(await publicEquipmentRows(id, "Bounce Houses", { equipmentDetailFields: FIELDS })).toEqual([]);
    expect(equipmentDetailsPublicOn({})).toBe(false);
  });

  it("only the category's fields, never Middletown or markup; the form ticks only the category's fields", () => {
    expect(publicDetailRows({ Capacity: "8", Area: "Middletown only" }, ["Capacity", "Area"], ["Capacity", "Area"])).toEqual([{ label: "Capacity", text: "8" }]);
    expect(publicDetailRows({ Capacity: "8", Secret: "x" }, ["Capacity", "Secret"], ["Capacity"])).toEqual([{ label: "Capacity", text: "8" }]);
    expect(publicDetailRows({ Capacity: "8" }, "not a list", ["Capacity"])).toEqual([]);
    const fd = new FormData();
    fd.set("detailPublic:Capacity", "1");
    fd.set("detailPublic:Other", "1");
    expect(publicFieldsFromForm(fd, ["Capacity", "Blower"])).toEqual(["Capacity"]);
  });

  it("public pages read equipment details only through the filter; the raw columns are on the private list", () => {
    for (const k of ["details", "detailsPublic"]) {
      expect(PRIVATE_ITEM_KEYS as readonly string[]).toContain(k);
      expect(PUBLIC_ITEM_KEYS as readonly string[]).not.toContain(k);
    }
    const page = readFileSync("src/app/rentals/[item]/page.tsx", "utf8");
    expect(page).toContain("publicEquipmentRows(");
    expect(page).not.toMatch(/schema\.products\.details|\.details\b(?!Public)/);
  });

  it("the migration only adds a column that starts empty", () => {
    const m = readFileSync("drizzle/0176_product_details_public.sql", "utf8");
    expect(m).toContain(`ADD COLUMN IF NOT EXISTS "details_public" jsonb NOT NULL DEFAULT '[]'::jsonb`);
  });
});
