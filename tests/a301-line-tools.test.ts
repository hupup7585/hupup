import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin A301 (Catalog item from a custom line) and A303 (things to bring, not
   charged). Both switches Off; the order's money and lines are never changed. A304 is a question for Abraham. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as T from "@/lib/order-line-tools";

const owner = { userId: 1, role: "owner" };
const sec = { userId: 2, role: "secretary" };
const mkOrder = async () => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 10000, totalCents: 10000 } as never).returning())[0];

describe("line tools", () => {
  it("both Off by default", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([T.serviceToItemOn(d), T.pullOnlyOn(d)]).toEqual([false, false]);
  });
  it("A301: Owner only, new item turned off, order untouched, logged", async () => {
    const o = await mkOrder();
    const [cat] = await db.insert(schema.categories).values({ name: "Line Cat", slug: `lc-${Math.random()}` } as never).returning();
    const [svc] = await db.insert(schema.orderServices).values({ orderId: o.id, name: "Popcorn machine", amountCents: 7500 }).returning();
    await expect(T.makeItemFromService(svc.id, cat.id, sec)).rejects.toBeInstanceOf(T.LineToolError);
    await expect(T.makeItemFromService(svc.id, 99999, owner)).rejects.toBeInstanceOf(T.LineToolError);
    const pid = await T.makeItemFromService(svc.id, cat.id, owner);
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, pid));
    expect([p.name, p.priceCents, p.active, p.quantity]).toEqual(["Popcorn machine", 7500, false, 1]);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.totalCents).toBe(10000);
    expect((await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, o.id))).length).toBe(1);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "catalog.item_from_line"))).length).toBe(1);
  });
  it("A303: things to bring are checked, listed, taken off (never deleted), and never touch money", async () => {
    const o = await mkOrder();
    await expect(T.addPullOnly(o.id, " ", 1, sec)).rejects.toBeInstanceOf(T.LineToolError);
    await expect(T.addPullOnly(o.id, "Cords", 0, sec)).rejects.toBeInstanceOf(T.LineToolError);
    await expect(T.addPullOnly(99999999, "Cords", 1, sec)).rejects.toBeInstanceOf(T.LineToolError);
    const id = await T.addPullOnly(o.id, "Extension cord", 2, sec);
    await T.addPullOnly(o.id, "Cooler", "1", sec);
    expect((await T.pullOnlyFor([o.id])).map((b) => `${b.qty} ${b.name}`)).toEqual(["2 Extension cord", "1 Cooler"]);
    expect(await T.removePullOnly(id, o.id + 1, sec)).toBe(false);
    expect(await T.removePullOnly(id, o.id, sec)).toBe(true);
    expect((await T.pullOnlyFor([o.id])).length).toBe(1);
    expect((await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, id)))[0].status).toBe("removed");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect([after.totalCents, after.subtotalCents]).toEqual([10000, 10000]);
  });
  it("wired on the order page behind both switches; the Catalog button for the Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('LT.serviceToItemOn(st) && staff.role === "owner"');
    expect(page).toContain("if (!itemOn && !pullOn) return null");
  });
});
