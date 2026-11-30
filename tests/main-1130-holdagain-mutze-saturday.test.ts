import { describe, expect, it, vi } from "vitest";

/* Main session, Nov 30: "Check availability again" on the payment link treated every phone booking on a closed day as a
 * day that can no longer be booked and removed its items. A Mutze Shabbos Saturday the phone books (Chanukah / Chol
 * Hamoed Saturday night, picked up Sunday) is closed by day but booked at night, so its items were always removed.
 * Now it is held again like any open day; a regular-week Saturday (the Admin switch Off) is still removed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { holdAgain } from "@/lib/late-payment";

const now = new Date("2026-12-09T17:00:00Z"); // Wednesday Dec 9, 2026, noon in New York (Chanukah week)
const ago = (m: number) => new Date(now.getTime() - m * 60_000);

async function phoneOrder(name: string, eventDate: string, pickupDate: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${name}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name, priceCents: 15000, quantity: 2, active: true }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate, pickupDate, subtotalCents: 15000, totalCents: 15000, holdExpiresAt: ago(3) } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  return o.id;
}

describe("Check availability again on a Mutze Shabbos Saturday phone booking", () => {
  it("Chanukah Saturday Dec 12, 2026 (pickup Sunday): held again, nothing removed", async () => {
    const id = await phoneOrder("Castle HA1", "2026-12-12", "2026-12-13");
    const r = await holdAgain([id], id, now);
    expect(r.removed).toBe(0);
    expect(r.held).toContain(id);
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(items).toHaveLength(1);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(now.getTime());
  });
  it("a regular-week Saturday (Jan 9, 2027, the Admin switch Off) is still a closed day: removed", async () => {
    const id = await phoneOrder("Castle HA2", "2027-01-09", "2027-01-10");
    const r = await holdAgain([id], id, now);
    expect(r.removed).toBe(1);
  });
});
