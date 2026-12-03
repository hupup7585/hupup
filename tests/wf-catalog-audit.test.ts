import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-14 (Website-First p.9, Dec 3, 2026): the audit log covers pricing changes and inventory adjustments. A
   catalog item's price, units owned, category, name or on/off, and a category's changes, are recorded with the old and
   new value, who and when. */
const h = vi.hoisted(() => ({ redirects: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  redirect: (u: string) => {
    h.redirects.push(decodeURIComponent(u));
    throw new Error("NEXT_REDIRECT");
  },
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveCategoryAction, saveProductAction } from "@/app/admin/(app)/catalog/actions";

let cat = 0;
let cat2 = 0;
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, x] of Object.entries(v)) fd.set(k, x);
  return fd;
};
const run = async (p: Promise<unknown>) => {
  await p.catch((e) => {
    if (!String(e).includes("NEXT_REDIRECT")) throw e;
  });
};
const audit = (action: string, id: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, action), eq(schema.auditLog.entityId, String(id))));

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Audit Castles", sortOrder: 1 }).returning())[0].id;
  cat2 = (await db.insert(schema.categories).values({ name: "Audit Slides", sortOrder: 2 }).returning())[0].id;
});

describe("catalog changes are in the activity log (WF-14)", () => {
  it("a new item, then a price change and a units-owned change, each with old and new values", async () => {
    await run(saveProductAction(form({ name: "Audit Castle", price: "150", quantity: "2", categoryId: String(cat), active: "on" })));
    const [p] = await db.select().from(schema.products).where(eq(schema.products.name, "Audit Castle"));
    const [added] = await audit("catalog.item_added", p.id);
    expect(added.after).toMatchObject({ name: "Audit Castle", priceCents: 15000, quantity: 2 });

    await run(saveProductAction(form({ id: String(p.id), name: "Audit Castle", price: "175", quantity: "3", categoryId: String(cat), active: "on" })));
    const [price] = await audit("catalog.price_changed", p.id);
    expect(price.before).toEqual({ priceCents: 15000, quantity: 2 });
    expect(price.after).toEqual({ priceCents: 17500, quantity: 3 });
    expect(price.createdAt).toBeTruthy();

    await run(saveProductAction(form({ id: String(p.id), name: "Audit Castle", price: "175", quantity: "3", categoryId: String(cat2) })));
    const [moved] = await audit("catalog.item_changed", p.id);
    expect(moved.before).toEqual({ categoryId: cat, active: true });
    expect(moved.after).toEqual({ categoryId: cat2, active: false });
  });
  it("saving with nothing changed adds no log line", async () => {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.name, "Audit Castle"));
    const count = async () => (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(p.id)))).length;
    const n = await count();
    await run(saveProductAction(form({ id: String(p.id), name: "Audit Castle", price: "175", quantity: "3", categoryId: String(cat2) })));
    expect(await count()).toBe(n);
  });
  it("a category's changes", async () => {
    await run(saveCategoryAction(form({ id: String(cat2), name: "Audit Slides", sortOrder: "5", active: "on" })));
    const [c] = await audit("catalog.category_changed", cat2);
    expect(c.before).toMatchObject({ sortOrder: 2 });
    expect(c.after).toMatchObject({ sortOrder: 5 });
  });
});
