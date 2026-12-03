import { describe, expect, it, vi } from "vitest";

/* Books deep check B-30 (Dec 3, 2026): income by category (rentals spread over the items' categories as in Income by
   Item), services and delivery, per month, quarter or year; the columns add up to the P&L's rental, delivery and
   services. On Reports and in the downloads. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

describe("income by category", () => {
  it("rentals by category, services and delivery; totals equal the P&L", async () => {
    const [jb] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const [lt] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 2, active: true }).returning();
    const castle = (await db.insert(schema.products).values({ categoryId: jb.id, name: "Castle C30", priceCents: 20_000, quantity: 5, active: true }).returning())[0].id;
    const laser = (await db.insert(schema.products).values({ categoryId: lt.id, name: "Laser set C30", priceCents: 10_000, quantity: 5, active: true }).returning())[0].id;
    const mk = async (date: string, lines: [number, number][], rental: number, delivery: number, services: number) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: date, pickupDate: date, subtotalCents: rental, totalCents: rental + delivery + services, paidCents: rental + delivery + services }).returning();
      for (const [productId, unit] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: unit });
      await B.addEntry({ entryDate: date, kind: "income", category: "Bookings", amountCents: rental + delivery + services, rentalCents: rental, deliveryCents: delivery, servicesCents: services, method: "cash", orderId: o.id, source: "auto" }, null);
    };
    await mk("2027-01-10", [[castle, 20_000], [laser, 10_000]], 28_001, 3_000, 0);
    await mk("2027-02-10", [[laser, 10_000]], 10_000, 0, 5_000);
    await B.addEntry({ entryDate: "2027-02-11", kind: "income", category: "Bookings", amountCents: 4_000, rentalCents: 4_000, method: "cash", source: "manual" }, null);
    const R = await import("@/lib/books-reports");
    const entries = await R.entriesBetween("2027-01-01", "2027-03-31");
    const c = await R.incomeByCategory(entries, "month");
    expect(c.periods).toEqual(["2027-01", "2027-02"]);
    expect(c.rows.map((r) => [r.name, r.byPeriod["2027-01"], r.byPeriod["2027-02"]])).toEqual([
      ["Jumping Balloons", 18_667, 0],
      ["Laser Tag", 9_334, 10_000],
      ["Other rentals", 0, 4_000],
      ["Services", 0, 5_000],
      ["Delivery", 3_000, 0],
    ]);
    const p = R.pnl(entries, "quarter");
    expect(c.totalCents).toBe(p.reduce((t, r) => t + r.rental + r.delivery + r.services, 0));
    const q = await R.incomeByCategory(entries, "quarter");
    expect(q.periods).toEqual(["2027 Q1"]);
    expect(q.totalCents).toBe(c.totalCents);
    const [sheet] = await R.buildBookReport("by-category", "2027-01-01", "2027-03-31", "month");
    expect(sheet.header).toEqual(["Category", "2027-01", "2027-02", "Total"]);
    expect(sheet.rows.at(-1)).toEqual(["Total", 310.01, 190, 500.01]);
  });
});
