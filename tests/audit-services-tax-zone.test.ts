import { describe, expect, it, vi } from "vitest";

/*
 * Payments deep audit (Dec 2, 2026): on an order whose total was set by hand (no tax percent saved), added services
 * were taxed at the business-wide rate even for a tax-exempt order or a zone with its own rate (item 51). Now they
 * follow the order's zone rate, and a tax-exempt order pays no tax on them. Nothing changes with no zone rates set.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { syncServiceTotals } from "@/lib/order-services";
import { taxOn } from "@/lib/pricing";

async function handSet(extra: Partial<typeof schema.orders.$inferInsert> = {}) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 0, deliveryFeeCents: 0, taxPercent: null, taxCents: 0, totalCents: 30000, ...extra }).returning();
  await db.insert(schema.orderServices).values({ orderId: o.id, name: "Extra setup", amountCents: 10000, taxable: true });
  await syncServiceTotals(db as never, o.id);
  return (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
}

describe("services on a hand-set total follow the zone rate and tax-exempt", () => {
  it("with no zone rates: the business-wide rate, as before", async () => {
    const o = await handSet({ deliveryZone: "area" });
    expect(o.servicesTaxCents).toBe(taxOn(10000, "8.125"));
    expect(o.totalCents).toBe(30000 + 10000 + taxOn(10000, "8.125"));
  });
  it("a zone with its own rate uses it", async () => {
    await saveSetting("taxRatesByZone" as never, JSON.stringify([{ zone: "area", percent: "7" }]) as never);
    const o = await handSet({ deliveryZone: "area" });
    expect(o.servicesTaxCents).toBe(700);
    await saveSetting("taxRatesByZone" as never, "" as never);
  });
  it("a tax-exempt order pays no tax on its services", async () => {
    const o = await handSet({ deliveryZone: "area", taxExempt: true });
    expect(o.servicesTaxCents).toBe(0);
    expect(o.totalCents).toBe(40000);
  });
});
