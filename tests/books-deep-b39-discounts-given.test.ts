import { describe, expect, it, vi } from "vitest";

/* Books deep check B-39 (Dec 3, 2026): discounts given per booking (offer, price set by hand, second day apart) and
   totals per offer per month. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";

describe("discounts given", () => {
  it("4th Sunday free shows the free day's value; hand price; totals", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const p = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle D39", priceCents: 20_000, quantity: 5, active: true }).returning())[0].id;
    const mk = async (date: string, o: Partial<typeof schema.orders.$inferInsert>, status = "CONFIRMED") => {
      const [r] = await db.insert(schema.orders).values({ status: status as never, channel: "POS", eventDate: date, pickupDate: date, subtotalCents: 20_000, totalCents: 20_000, ...o }).returning();
      await db.insert(schema.orderItems).values({ orderId: r.id, productId: p, qty: 1, unitPriceCents: 20_000 });
      return r.id;
    };
    const sunday = await mk("2027-03-28", { subtotalCents: 0, offerDiscountCents: 20_000, offerNote: "4th Sunday free" });
    const hand = await mk("2027-03-10", { subtotalCents: 15_000, handPriceCents: 15_000, handPriceReason: "Repeat school" });
    await mk("2027-03-11", {});
    await mk("2027-03-12", { subtotalCents: 0, offerDiscountCents: 20_000, offerNote: "4th Sunday free" }, "CANCELLED");
    const second = await mk("2027-04-04", { subtotalCents: 30_000, offerDiscountCents: -10_000, offerNote: "Thursday to Sunday: 1.5 times the rental" });
    const R = await import("@/lib/books-reports");
    const d = await R.discountsGiven("2027-03-01", "2027-04-30");
    expect(d.rows.map((r) => [r.orderId, r.offer, r.offerCents, r.handCents, r.secondDayCents, r.totalCents])).toEqual([
      [hand, "", 0, 5_000, 0, 5_000],
      [sunday, "4th Sunday free", 20_000, 0, 0, 20_000],
      [second, "", 0, 0, 10_000, 0],
    ]);
    expect(d.totals).toEqual([
      { month: "2027-03", name: "4th Sunday free", count: 1, cents: 20_000 },
      { month: "2027-03", name: "Price set by hand", count: 1, cents: 5_000 },
    ]);
    const sheets = await R.buildBookReport("discounts", "2027-03-01", "2027-04-30");
    expect(sheets.map((s) => s.name)).toEqual(["Discounts given", "By offer and month"]);
  });
});
