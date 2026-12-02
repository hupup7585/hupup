import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Item 41 (new plan, Abraham, Dec 2, 2026): which add-ons go with which items (required or optional), and stock groups
   chosen in Admin. With nothing changed, items keep their own stock and the type add-ons are optional (R5). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { db, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { stockGroupIds } from "@/lib/availability";
import { saveProductAction } from "@/app/admin/(app)/catalog/actions";
import { defsToSave, typeDefs } from "@/lib/item-types";

const save = async (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  await saveProductAction(fd).catch((e) => {
    if (!String(e?.message).includes("NEXT_REDIRECT")) throw e;
  });
};

describe("Item 41: add-ons and shared stock", () => {
  it("a stock group chosen in Admin makes items share one unit, and is logged", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Water fun 41", slug: "water-fun-41" } as never).returning();
    const [a] = await db.insert(schema.products).values({ name: "Slide A 41", categoryId: cat.id, priceCents: 10000, quantity: 1 } as never).returning();
    const [b] = await db.insert(schema.products).values({ name: "Slide B 41", categoryId: cat.id, priceCents: 10000, quantity: 1 } as never).returning();
    expect(await stockGroupIds(a.id)).toEqual([a.id]);
    const base = (p: { id: number; name: string }) => ({ id: String(p.id), name: p.name, price: "100", quantity: "1", categoryId: String(cat.id), active: "on" });
    await save({ ...base(a), stockGroup: "One slide" });
    await save({ ...base(b), stockGroup: "One slide" });
    expect((await stockGroupIds(a.id)).sort()).toEqual([a.id, b.id].sort());
    const logs = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "catalog.stock_group_changed"), eq(schema.auditLog.entityId, String(a.id))));
    expect(logs).toHaveLength(1);
    // a form without the box leaves the group alone; blank takes it out
    await save(base(a));
    expect((await db.select().from(schema.products).where(eq(schema.products.id, a.id)))[0].stockGroup).toBe("One slide");
    await save({ ...base(a), stockGroup: "" });
    expect(await stockGroupIds(a.id)).toEqual([a.id]);
  });

  it("type add-ons can be marked required; only add-ons in the list can be", () => {
    const defs = typeDefs({ categories: {}, products: {} }).map((d) => (d.id === "laser_tag" ? { ...d, required: ["laser_addons", "paddle_boat"] } : d));
    const saved = defsToSave(defs);
    expect(saved.find((d) => d.id === "laser_tag")!.required).toEqual(["laser_addons"]);
    expect(saved.find((d) => d.id === "jumping_balloon")!.required).toBeUndefined();
  });

  it("the Catalog shows the Shares Stock With box and the groups", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain("Shares Stock with (Group Name)");
    expect(page).toContain("data-stock-groups");
    expect(readFileSync("src/app/admin/(app)/catalog/types/TypeListEditor.tsx", "utf8")).toContain("data-addon-required");
  });
});
