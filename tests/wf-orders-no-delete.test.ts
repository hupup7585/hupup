import { describe, expect, it, vi } from "vitest";

/* New plan (Website-First p.6: order numbers are unique and never reused; Dec 3, 2026), migration 0136: with the Owner's
   switch "Orders can never be deleted" on, the database refuses to delete an order or empty the orders table. Off (the
   default) = as today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const order = async () =>
  (await db.insert(schema.orders).values({ status: "CANCELLED", channel: "POS", eventDate: "2027-01-05", pickupDate: "2027-01-06", subtotalCents: 1000 }).returning())[0].id;

describe("orders can never be deleted (switch, migration 0136)", () => {
  it("Off by default: as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).ordersNoDeleteOn).toBe(false);
    const id = await order();
    await db.delete(schema.orders).where(eq(schema.orders.id, id));
    expect(await db.select().from(schema.orders).where(eq(schema.orders.id, id))).toEqual([]);
  });
  it("On: deleting an order, or emptying the table, is refused and the order stays", async () => {
    const id = await order();
    await saveSetting("ordersNoDeleteOn" as never, true as never);
    try {
      await expect(db.delete(schema.orders).where(eq(schema.orders.id, id))).rejects.toThrow();
      await expect(db.execute(sql`TRUNCATE orders CASCADE`)).rejects.toThrow();
      expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id))).length).toBe(1);
      // cancelling and changing an order still work
      await db.update(schema.orders).set({ notes: "still editable" }).where(eq(schema.orders.id, id));
    } finally {
      await saveSetting("ordersNoDeleteOn" as never, false as never);
    }
  });
});
