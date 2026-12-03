import { describe, expect, it, vi } from "vitest";

/* Books Spec P4-12, P5-2 (Dec 3, 2026): profit by customer, channel, who placed it, offer, season and item category. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { jobCostReport } from "@/lib/books-more-reports";
import { PROFIT_DIMENSIONS, isDimension, profitBy, profitByOn } from "@/lib/books-profit-by";

describe("Books Spec P4-12: profit by", () => {
  it("off to start; dimensions checked", async () => {
    expect(await profitByOn()).toBe(false);
    await saveSetting("booksProfitBy", "on");
    expect(await profitByOn()).toBe(true);
    expect(Object.keys(PROFIT_DIMENSIONS)).toEqual(["customer", "channel", "staff", "promotion", "season", "category"]);
    expect(isDimension("customer")).toBe(true);
    expect(isDimension("constructor")).toBe(false);
  });

  it("groups each booking's profit; totals match Profit per Event", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
    const [boat] = await db.insert(schema.categories).values({ name: "Paddle Boats", sortOrder: 2, active: true }).returning();
    const castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle PB", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
    const paddle = (await db.insert(schema.products).values({ categoryId: boat.id, name: "Paddle PB", priceCents: 5000, quantity: 5, active: true }).returning())[0].id;
    const [c1] = await db.insert(schema.customers).values({ name: "Cheder A", phone: "+18455550701" }).returning();
    const [c2] = await db.insert(schema.customers).values({ name: "Family B", phone: "+18455550702" }).returning();
    const mk = async (customerId: number, channel: "PHONE" | "POS", eventDate: string, items: [number, number][], paid: number, cost: number, extra: Record<string, unknown> = {}) => {
      const [o] = await db.insert(schema.orders).values({ customerId, status: "CONFIRMED", channel, eventDate, pickupDate: eventDate, subtotalCents: paid, totalCents: paid, paidCents: paid, ...extra } as never).returning();
      for (const [productId, unit] of items) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: unit });
      await db.insert(schema.bookEntries).values({ entryDate: eventDate, kind: "income", category: "Bookings", amountCents: paid, method: "cash", orderId: o.id } as never);
      if (cost) await db.insert(schema.bookEntries).values({ entryDate: eventDate, kind: "expense", category: "Fuel and vehicle", amountCents: cost, method: "cash", orderId: o.id } as never);
      return o.id;
    };
    await mk(c1.id, "POS", "2027-03-23", [[castle, 20000], [paddle, 5000]], 25000, 3000, { createdByName: "Leah", offerNote: "Purim offer", offerDiscountCents: 1000 }); // Purim (Adar II 14, 5787)
    await mk(c1.id, "PHONE", "2027-07-01", [[paddle, 5000], [paddle, 5000], [castle, 8000]], 18000, 0);
    await mk(c2.id, "PHONE", "2027-07-02", [[castle, 20000]], 20000, 5000);
    await db.insert(schema.orders).values({ customerId: c2.id, status: "CANCELLED", channel: "PHONE", eventDate: "2027-07-03", pickupDate: "2027-07-03", subtotalCents: 9999, totalCents: 9999 } as never);

    const total = await jobCostReport("2027-01-01", "2027-12-31");
    const byCustomer = await profitBy("customer", "2027-01-01", "2027-12-31");
    expect(byCustomer.rows.map((r) => [r.name, r.bookings, r.incomeCents, r.costCents, r.profitCents])).toEqual([
      ["Cheder A", 2, 43000, 3000, 40000],
      ["Family B", 1, 20000, 5000, 15000],
    ]);
    expect(byCustomer.total).toMatchObject({ bookings: 3, incomeCents: total.incomeCents, costCents: total.costCents, profitCents: total.profitCents });
    for (const d of Object.keys(PROFIT_DIMENSIONS) as (keyof typeof PROFIT_DIMENSIONS)[]) {
      const r = await profitBy(d, "2027-01-01", "2027-12-31");
      expect(r.rows.reduce((t, x) => t + x.profitCents, 0), d).toBe(total.profitCents);
    }
    expect((await profitBy("channel", "2027-01-01", "2027-12-31")).rows.map((r) => r.name)).toEqual(["Phone", "Admin"]);
    expect((await profitBy("staff", "2027-01-01", "2027-12-31")).rows.map((r) => r.name).sort()).toEqual(["Leah", "Phone line"]);
    expect((await profitBy("promotion", "2027-01-01", "2027-12-31")).rows.map((r) => r.name).sort()).toEqual(["No offer", "Purim offer"]);
    expect((await profitBy("season", "2027-01-01", "2027-12-31")).rows.map((r) => r.name).sort()).toEqual(["Purim", "Summer"]);
    // the July 1 booking: paddle 100.00 against castle 80.00, so Paddle Boats
    expect((await profitBy("category", "2027-01-01", "2027-12-31")).rows.map((r) => [r.name, r.bookings])).toEqual([["Bounce Houses", 2], ["Paddle Boats", 1]]);
  });
});
