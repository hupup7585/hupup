import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A253, A254, A255 and A335 (Complete Rental Appendix A p32-35):
 *  - A254 "Conflict list for all upcoming conflicts" and A255 "See which orders cause a conflict": every upcoming day
 *    booked beyond stock, with the orders that hold the item that day (switch stockConflictListOn, Off = no card).
 *  - A253 "Conflict warnings for close events" (bookings too close together to deliver): close turnarounds, where the
 *    units picked up in the morning must go out again the same day.
 *  - A335 "Late returns flagged": orders still Delivered after their pickup day (switch lateReturnsOn, Off = none).
 * Read only: nothing is changed.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { lateReturns, lateReturnsOn, stockConflictListOn, stockConflicts } from "@/lib/stock-conflicts";

const TODAY = todayISO();
const D = (n: number) => addDays(TODAY, n);
let castle = 0;
let slide = 0;
const order = async (eventDate: string, pickupDate: string, items: [number, number][], status: "CONFIRMED" | "DELIVERED" | "PICKED_UP" | "CANCELLED" = "CONFIRMED") => {
  const [o] = await db.insert(schema.orders).values({ status, channel: "POS", eventDate, pickupDate, subtotalCents: 10000, totalCents: 10000 }).returning();
  for (const [productId, qty] of items) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 });
  return o.id;
};
const ids = { over1: 0, over2: 0, out: 0, back: 0, late: 0, onTime: 0, cancelled: 0 };

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 10000, quantity: 1, active: true }).returning())[0].id;
  // the Castle (1 unit) is booked twice on day 10 (a conflict, e.g. after a unit was lost or a late payment came in)
  ids.over1 = await order(D(10), D(11), [[castle, 1]]);
  ids.over2 = await order(D(10), D(11), [[castle, 1]]);
  ids.cancelled = await order(D(10), D(11), [[castle, 1]], "CANCELLED");
  // the Slide (1 unit) goes out on day 20, is picked up the morning of day 21, and goes out again that same day
  ids.out = await order(D(20), D(21), [[slide, 1]]);
  ids.back = await order(D(21), D(22), [[slide, 1]]);
  // late return: delivered 5 days ago, pickup was 3 days ago, still Delivered
  ids.late = await order(D(-5), D(-3), [[slide, 1]], "DELIVERED");
  // on time: picked up already, and a Delivered order whose pickup is today (not late yet)
  await order(D(-5), D(-3), [[castle, 1]], "PICKED_UP");
  ids.onTime = await order(D(-1), TODAY, [[castle, 1]], "DELIVERED");
});

describe("A253-A255 stock conflicts and A335 late returns (both switches Off = today)", () => {
  it("both switches are Off by default, in All Settings, and the Dashboard card shows nothing while they are off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stockConflictListOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).lateReturnsOn).toBe(false);
    expect(configDef("stockConflictListOn")).toBeTruthy();
    expect(configDef("lateReturnsOn")).toBeTruthy();
    expect(stockConflictListOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(lateReturnsOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(stockConflictListOn({ stockConflictListOn: true })).toBe(true);
    const card = readFileSync("src/app/admin/(app)/ProblemCards.tsx", "utf8");
    expect(card).toContain("if (!conflictsOn && !lateOn) return null;");
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("<StockConflictsCard today={today} />");
  });

  it("A254 / A255: one list of every upcoming overbooked day, naming each order that holds the item (a cancelled one is not listed)", async () => {
    const c = await stockConflicts(TODAY);
    const day = c.overbooked.filter((r) => r.productId === castle);
    expect(day.map((r) => r.day)).toEqual([D(10)]);
    expect(day[0]).toMatchObject({ name: "Castle", booked: 2, owned: 1 });
    expect(day[0].orders.map((o) => o.orderId).sort((a, b) => a - b)).toEqual([ids.over1, ids.over2]);
    expect(day[0].orders.map((o) => o.orderId)).not.toContain(ids.cancelled);
  });

  it("A253: a close turnaround (picked up the morning it goes out again) names both orders; not an overbooked day", async () => {
    const c = await stockConflicts(TODAY);
    const close = c.close.filter((r) => r.productId === slide);
    expect(close.map((r) => r.day)).toEqual([D(21)]);
    expect(close[0].pickingUp.map((o) => o.orderId)).toEqual([ids.out]);
    expect(close[0].goingOut.map((o) => o.orderId)).toEqual([ids.back]);
    expect(c.overbooked.some((r) => r.productId === slide)).toBe(false);
  });

  it("A335: an order still Delivered after its pickup day is listed with its days late and items; on-time and picked-up ones are not", async () => {
    const late = await lateReturns(TODAY);
    expect(late.map((r) => r.orderId)).toEqual([ids.late]);
    expect(late[0]).toMatchObject({ pickupDate: D(-3), daysLate: 3, items: ["Slide"] });
  });

  it("read only: the conflict and late-return lists change no order", async () => {
    const before = await db.select().from(schema.orders);
    await stockConflicts(TODAY);
    await lateReturns(TODAY);
    expect(await db.select().from(schema.orders)).toEqual(before);
  });
});
