import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-5-9 (Website-First p.6, Dec 3, 2026): the Stock by Day grid (switch stockViewOn, default Off) shows owned,
   booked, held, blocked or spare, and free per item and day, from the same count the bookings use. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { stockView } from "@/lib/stock-view";
import { checkBookable } from "@/lib/availability";

const DAY = "2027-09-14"; // a Tuesday
let castle = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: DAY, pickupDate: "2027-09-15", subtotalCents: 10000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle, qty: 1, unitPriceCents: 10000 });
  const [h] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: DAY, pickupDate: "2027-09-15", subtotalCents: 10000, holdExpiresAt: new Date(Date.now() + 3_600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: h.id, productId: castle, qty: 1, unitPriceCents: 10000 });
  await db.insert(schema.stockBlocks).values({ productId: castle, qty: 1, fromDate: DAY, toDate: DAY, reason: "Repair" });
});

describe("Stock by Day grid (WF-5-9)", () => {
  it("is off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stockViewOn).toBe(false);
  });
  it("shows booked, held, blocked and free; free matches what the booking check allows", async () => {
    await saveSetting("stockBlocksOn" as never, true as never);
    try {
      const v = await stockView(DAY, 2);
      const cell = v.rows.find((r) => r.productId === castle)!.days[0];
      expect(cell).toEqual({ owned: 5, booked: 1, held: 1, kept: 1, free: 2 });
      expect(await checkBookable(castle, 5, DAY)).toBe(cell.free);
      expect(v.rows.find((r) => r.productId === castle)!.days[1]).toEqual({ owned: 5, booked: 0, held: 0, kept: 0, free: 5 });
    } finally {
      await saveSetting("stockBlocksOn" as never, false as never);
    }
  });
  it("items that share units: a booking of one lowers the other's Free, as the booking check counts it (Main's audit)", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Mazes Sv", sortOrder: 2, active: true }).returning();
    const a = (await db.insert(schema.products).values({ categoryId: c.id, name: "Maze A Sv", priceCents: 1, quantity: 2, active: true, stockGroup: "maze-sv" }).returning())[0].id;
    const b = (await db.insert(schema.products).values({ categoryId: c.id, name: "Maze B Sv", priceCents: 1, quantity: 2, active: true, stockGroup: "maze-sv" }).returning())[0].id;
    const day = "2027-09-21";
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: day, pickupDate: "2027-09-22", subtotalCents: 1 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: a, qty: 1, unitPriceCents: 1 });
    const v = await stockView(day, 1);
    const cellA = v.rows.find((r) => r.productId === a)!.days[0];
    const cellB = v.rows.find((r) => r.productId === b)!.days[0];
    expect([cellA.booked, cellA.free, cellB.booked, cellB.free]).toEqual([1, 1, 0, 1]);
    expect(await checkBookable(b, 2, day)).toBe(cellB.free);
  });
});
