import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan CR-4 (Complete Rental p6 §4.1, plan item 32): "Trying to delete an order with history is refused; archiving
 * hides it and keeps everything." Migration 0174 (archived_at, archived_by), switch orderArchiveOn (Off = today). The
 * delete refusal is the existing trigger orders_no_delete (migration 0136, switch ordersNoDeleteOn, Off by default; the
 * Owner's click). The ON DELETE rules are not changed (docs/cr4-restrict-plan.md).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { archiveOrder, unarchiveOrder, archiveListSql } from "@/lib/order-archive";
import { listOrders } from "@/lib/admin-queries";

const owner = { userId: null, role: "owner", name: "Abraham" };
const secretary = { userId: 7, role: "secretary", name: "Leah" };

async function orderWithHistory(status: "CANCELLED" | "PICKED_UP" | "CONFIRMED" = "PICKED_UP") {
  const [c] = await db.insert(schema.customers).values({ name: "Archive Test", phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}` }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: `Bounce Houses ${Math.random()}` }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Castle ${Math.random()}`, priceCents: 10000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-07", pickupDate: "2027-02-08", subtotalCents: 10000, totalCents: 10813, paidCents: 10813 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
  if (status !== "CONFIRMED") await db.update(schema.orders).set({ status }).where(eq(schema.orders.id, o.id)); // a second history row
  return o.id;
}
const counts = async (id: number) => ({
  items: (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).length,
  history: (await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id))).length,
});
const listed = async (id: number, showArchived = false) => (await listOrders({ status: "ALL", showCancelled: true, showArchived })).some((r) => Number(r.id) === id);

describe("CR-4: archive instead of delete", () => {
  it("both switches are Off by default (today)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderArchiveOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).ordersNoDeleteOn).toBe(false);
  });

  it("Off: no order can be archived and every order is listed, as today", async () => {
    const id = await orderWithHistory();
    const r = await archiveOrder(id, owner);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("turned off");
    expect((await db.select({ a: schema.orders.archivedAt }).from(schema.orders).where(eq(schema.orders.id, id)))[0].a).toBeNull();
    expect(await listed(id)).toBe(true);
    expect(archiveListSql(false, false)).toBeTruthy();
  });

  it("trying to delete an order with history is refused (ordersNoDeleteOn on); everything stays", async () => {
    const id = await orderWithHistory();
    const before = await counts(id);
    expect(before.history).toBeGreaterThanOrEqual(2);
    await saveSetting("ordersNoDeleteOn" as never, true as never);
    try {
      await expect(db.delete(schema.orders).where(eq(schema.orders.id, id))).rejects.toThrow();
      expect(await counts(id)).toEqual(before);
    } finally {
      await saveSetting("ordersNoDeleteOn" as never, false as never);
    }
  });

  it("audit of the trigger: also refused when the switch is saved as the text \"true\"; Off lets a test delete as today", async () => {
    const id = await orderWithHistory();
    await db.execute(sql`INSERT INTO app_settings (key, value) VALUES ('ordersNoDeleteOn', '"true"'::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    try {
      await expect(db.execute(sql`DELETE FROM orders WHERE id = ${id}`)).rejects.toThrow();
    } finally {
      await saveSetting("ordersNoDeleteOn" as never, false as never);
    }
    await db.delete(schema.orders).where(eq(schema.orders.id, id)); // Off: as today (lines and history cascade)
    expect(await counts(id)).toEqual({ items: 0, history: 0 });
  });

  it("On: archiving hides the order from All Orders and keeps everything; Unarchive brings it back", async () => {
    const id = await orderWithHistory("PICKED_UP");
    const before = await counts(id);
    const [row0] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    await saveSetting("orderArchiveOn" as never, true as never);
    try {
      expect(await listed(id)).toBe(true);
      const r = await archiveOrder(id, owner);
      expect(r.ok).toBe(true);
      const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
      expect(row.archivedAt).not.toBeNull();
      expect(row.archivedBy).toBe("Abraham");
      // everything kept: the same money, status, lines and history
      expect({ ...row, archivedAt: null, archivedBy: null, updatedAt: null }).toEqual({ ...row0, updatedAt: null });
      expect(await counts(id)).toEqual(before);
      expect(await listed(id)).toBe(false);
      expect(await listed(id, true)).toBe(true); // Show Archived
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)));
      expect(log.map((l) => l.action)).toContain("order.archived");
      expect((await unarchiveOrder(id, owner)).ok).toBe(true);
      expect(await listed(id)).toBe(true);
      expect(await counts(id)).toEqual(before);
    } finally {
      await saveSetting("orderArchiveOn" as never, false as never);
    }
  });

  it("On: only the Owner, and only a finished order; Unarchive works with the switch Off too", async () => {
    const open = await orderWithHistory("CONFIRMED");
    const done = await orderWithHistory("CANCELLED");
    await saveSetting("orderArchiveOn" as never, true as never);
    try {
      expect((await archiveOrder(done, secretary)).ok).toBe(false);
      const r = await archiveOrder(open, owner);
      expect(r.ok).toBe(false);
      expect(r.message).toContain("Only a cancelled");
      expect((await archiveOrder(done, owner)).ok).toBe(true);
    } finally {
      await saveSetting("orderArchiveOn" as never, false as never);
    }
    expect(await listed(done)).toBe(true); // Off: listed again, as today
    expect((await unarchiveOrder(done, secretary)).ok).toBe(false);
    expect((await unarchiveOrder(done, owner)).ok).toBe(true);
    expect((await db.select({ a: schema.orders.archivedAt }).from(schema.orders).where(eq(schema.orders.id, done)))[0].a).toBeNull();
  });

  it("the migration only adds; the order lines still cascade (unchanged in this step)", () => {
    const m = readFileSync("drizzle/0174_order_archive.sql", "utf8");
    expect(m).toMatch(/ADD COLUMN IF NOT EXISTS "archived_at"/);
    expect(m.split("\n").filter((l) => !l.startsWith("--")).join("\n")).not.toMatch(/\bDROP\b|\bDELETE\b|\bRESTRICT\b|\bUPDATE\b/i);
    expect(readFileSync("docs/cr4-restrict-plan.md", "utf8")).toContain("two-step");
  });
});
