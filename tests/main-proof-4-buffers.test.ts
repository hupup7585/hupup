import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026), checklist A256, A257, A258 (Complete Rental Appendix A p32):
 *  - A258 "Buffer window on all orders": "*" in rentalBufferDays = every item (switch rentalBuffersOn, Off = today).
 *  - A256 "Buffer time before/after rentals": "b:" entries hold days BEFORE delivery (after pickup already existed, CR-7).
 *  - A257 "Travel/cleaning buffer on one order": an order's own days before and after (switch orderBufferDaysOn, Off).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable } from "@/lib/availability";
import { createOrderWithItems } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { beforeDaysOf, bufferDaysOf, parseRentalBufferDays, rentalBufferDaysRule } from "@/lib/rental-buffer-days";
import { withBufferDays } from "@/lib/stock-rules-edit";
import { setOrderBufferDays, OrderBufferError } from "@/lib/order-buffers";
import { saveEventDetails } from "@/lib/event-details";

const next = (d: string, n = 1) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
let house = 0;
let boat = 0;
let n = 0;
const book = async (productId: number, day: string) => {
  n++;
  const r = await createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: day, pickupDate: next(day), channel: "POS", status: "CONFIRMED", customer: { name: `Buffer ${n}`, phone: `+1845555${String(3000 + n)}` } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.orderId;
};
const free = (id: number, day: string) => checkBookable(id, 1, day, db, next(day));
const owner = { userId: null, role: "owner" };

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [b] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle House", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat", priceCents: 6000, quantity: 1, active: true }).returning())[0].id;
});

describe("A256 / A258: before-delivery days and one buffer for every item (rentalBuffersOn)", () => {
  it("the list reads * (every item) and b: (before delivery); an item's own entry wins; the check accepts them; the stock rules editor keeps them", () => {
    const b = parseRentalBufferDays('{"*": 1, "12": 0, "b:*": 2, "b:c:3": 1}');
    expect(bufferDaysOf(b, 12, 3)).toBe(0); // the item's own 0 wins over *
    expect(bufferDaysOf(b, 13, 3)).toBe(1); // * for every other item
    expect(beforeDaysOf(b, 13, 3)).toBe(1); // b:c:3 wins over b:*
    expect(beforeDaysOf(b, 13, 4)).toBe(2);
    expect(rentalBufferDaysRule('{"*": 1, "b:12": 2, "b:c:3": 1, "b:*": 0}')).toBeNull();
    expect(rentalBufferDaysRule('{"b:x": 1}')).toMatch(/b: in front/);
    const kept = JSON.parse(withBufferDays('{"*": 1, "b:12": 2}', "c:4", "3"));
    expect(kept).toEqual({ "c:4": 3, "*": 1, "b:12": 2 });
    // today's lists read exactly as before
    const old = parseRentalBufferDays('{"12": 1, "c:3": 2}');
    expect([bufferDaysOf(old, 12, 3), bufferDaysOf(old, 13, 3), bufferDaysOf(old, 13, 4), beforeDaysOf(old, 12, 3)]).toEqual([1, 2, 0, 0]);
  });

  it("A258 On with * = 1: every item holds its pickup day too; Off: today (the pickup day is free)", async () => {
    const day = "2027-06-07"; // Monday, picked up Tuesday
    await book(house, day);
    await saveSetting("rentalBufferDays" as never, '{"*": 1}' as never);
    expect(await free(house, next(day))).toBe(1); // switch Off: today
    await saveSetting("rentalBuffersOn" as never, true as never);
    try {
      // as CR-7: a unit picked up on day P stays out from P through P + 1
      expect(await free(house, next(day))).toBe(0);
      expect(await free(house, next(day, 2))).toBe(0);
      expect(await free(house, next(day, 3))).toBe(1);
    } finally {
      await saveSetting("rentalBuffersOn" as never, false as never);
      await saveSetting("rentalBufferDays" as never, "" as never);
    }
  });

  it("A256 On with b: = 1: a booking holds the day before its delivery, and a new booking needs its own day before free", async () => {
    const day = "2027-06-16"; // Wednesday
    await book(boat, day);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [`b:${boat}`]: 1 }) as never);
    expect(await free(boat, next(day, -1))).toBe(1); // Off: Tuesday is free, as today
    expect(await free(boat, next(day))).toBe(1); // Off: Thursday (pickup day) is free, as today
    await saveSetting("rentalBuffersOn" as never, true as never);
    try {
      expect(await free(boat, next(day, -1))).toBe(0); // Tuesday is the booked boat's preparation day
      expect(await free(boat, next(day))).toBe(0); // a Thursday booking needs Wednesday (its own day before) free
      expect(await free(boat, next(day, 2))).toBe(1); // Friday needs Thursday: free
      expect(await free(house, next(day, -1))).toBe(1); // other items are not affected
    } finally {
      await saveSetting("rentalBuffersOn" as never, false as never);
      await saveSetting("rentalBufferDays" as never, "" as never);
    }
  });
});

describe("A257: buffer days on one order (orderBufferDaysOn, Off = today)", () => {
  it("is an Admin switch, Off to start; refused while Off; refused for a Delivery login", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderBufferDaysOn).toBe(false);
    expect(configDef("orderBufferDaysOn")).toBeTruthy();
    const id = await book(house, "2027-07-05");
    await expect(setOrderBufferDays(id, "1", "1", owner)).rejects.toThrow(/turned off/);
    await expect(setOrderBufferDays(id, "1", "1", { userId: null, role: "delivery" }, { orderBufferDaysOn: true })).rejects.toThrow(/Owner or the Secretary/);
    await expect(setOrderBufferDays(id, "99", "", owner, { orderBufferDaysOn: true })).rejects.toThrow(OrderBufferError);
  });

  it("On: one order's days before and after count on every check; the activity log has it; Off again: not counted", async () => {
    const day = "2027-07-14"; // Wednesday
    const id = await book(house, day);
    await saveSetting("orderBufferDaysOn" as never, true as never);
    try {
      expect(await setOrderBufferDays(id, "1", "2", { userId: null, role: "secretary" })).toEqual({ before: 1, after: 2 });
      expect(await free(house, next(day, -1))).toBe(0); // Tuesday: held before delivery
      // Thursday (pickup day) through Saturday: held after pickup (as CR-7, pickup day P through P + 2)
      expect(await free(house, next(day, 1))).toBe(0);
      expect(await free(house, next(day, 3))).toBe(0);
      expect(await free(house, next(day, 4))).toBe(1);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
      expect(o.eventDetails).toMatchObject({ bufferBeforeDays: "1", bufferAfterDays: "2" });
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.buffer_days"));
      expect(log.some((l) => l.entityId === String(id))).toBe(true);
      // the Event Details box keeps them when it saves
      await saveEventDetails(id, { venue: "Shul Hall" }, null);
      expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].eventDetails).toMatchObject({ venue: "Shul Hall", bufferBeforeDays: "1", bufferAfterDays: "2" });
    } finally {
      await saveSetting("orderBufferDaysOn" as never, false as never);
    }
    expect(await free(house, next(day, -1))).toBe(1); // Off: today
    expect(await free(house, next(day, 1))).toBe(1);
  });

  it("On: refused when another booking already has the units on those days; nothing changes", async () => {
    const day = "2027-08-02"; // Monday
    const id = await book(house, day);
    await book(house, next(day, 2)); // Wednesday's booking of the only house
    await saveSetting("orderBufferDaysOn" as never, true as never);
    try {
      await expect(setOrderBufferDays(id, "", "1", owner)).rejects.toThrow(/another booking already has this item/);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
      expect((o.eventDetails as Record<string, unknown>).bufferAfterDays).toBeUndefined();
      // 0 and 0 takes them off; a day that is free is accepted
      expect(await setOrderBufferDays(id, "1", "", owner)).toEqual({ before: 1, after: 0 });
      expect(await setOrderBufferDays(id, "", "", owner)).toEqual({ before: 0, after: 0 });
    } finally {
      await saveSetting("orderBufferDaysOn" as never, false as never);
    }
  });
});
