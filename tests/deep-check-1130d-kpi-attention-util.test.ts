import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z21: a part-paid booking in Needs attention counts as awaiting payment (its balance). Z22: fleet
   utilization counts each day a unit is out once (a same-day pickup is one day, never 200%; Thursday to Monday is 4). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { kpis } from "@/lib/admin-queries";
describe("Z21 / Z22: Dashboard", () => {
  it("Z21: Needs attention, $300 with $100 paid: awaiting $200", async () => {
    await db.insert(schema.orders).values({ status: "NEEDS_ATTENTION", channel: "POS", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: 30000, totalCents: 30000, paidCents: 10000 } as never);
    const k = await kpis("2027-01-01", "2027-01-31");
    expect(k.pendingCount).toBe(1);
    expect(k.pendingCents).toBe(20000);
  });
  it("Z22: one unit out one day (same-day pickup) over a 1-day range = 100%; Thu-Mon = 4 days", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce util", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Util castle", priceCents: 10000, quantity: 1 }).returning();
    await db.update(schema.products).set({ active: false }).where((await import("drizzle-orm")).ne(schema.products.id, p.id));
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-10", subtotalCents: 10000 } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    expect((await kpis("2027-02-10", "2027-02-10")).utilization).toBe(1);
    const [o2] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-18", pickupDate: "2027-02-22", subtotalCents: 10000 } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o2.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    expect((await kpis("2027-02-18", "2027-02-24")).utilization).toBeCloseTo(4 / 7);
  });
});
