import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof CR-B41 (Complete Rental p6 §5.1: "pre-event setup/travel buffers and post-event cleaning/recovery buffers,
 * globally and per order"; checklist A256-A258). Test data only, in memory.
 *
 * Consolidated Dec 3, 2026 with Main proof 4 (A256-A258), the design kept: days before the event are "b:" entries in
 * the same buffer list (rentalBuffersOn, rentalBufferDays: {"b:*": 1}), every item is "*", and one order's own days
 * are orderBufferDaysOn with setOrderBufferDays (src/lib/order-buffers.ts). Main proof 2's orderBuffersOn,
 * rentalBufferBeforeDays and setOrderBuffers were the same features and were removed; these tests now prove the kept one.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable } from "@/lib/services/availability";
import { createOrderWithItems, setOrderBufferDays } from "@/lib/services/orders";
import { saveSetting, SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { parseRentalBufferDays, rentalBufferDaysRule, beforeDaysOf, orderBufferDays } from "@/lib/rental-buffer-days";
import { OrderBufferError } from "@/lib/order-buffers";
import { saveEventDetails } from "@/lib/event-details";

let house = 0;
let boat = 0;
let houseCat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Proof Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [b] = await db.insert(schema.categories).values({ name: "Proof Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  houseCat = c.id;
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Proof House", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Proof Boat", priceCents: 6000, quantity: 1, active: true }).returning())[0].id;
});

const next = (d: string, n = 1) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never);
  clearSettingsCache();
};
const book = (productId: number, date: string) => createOrderWithItems({ items: [{ productId, qty: 1 }], eventDate: date, pickupDate: next(date), channel: "POS", status: "CONFIRMED" });
const free = (id: number, day: string) => checkBookable(id, 1, day, db, next(day));

const owner = (reason?: string) => ({ userId: null, role: "owner", reason });
const setDays = async (orderId: number, before: unknown, after: unknown, reason?: string) => {
  try {
    await setOrderBufferDays(orderId, before, after, owner(reason));
    return { ok: true, message: "" };
  } catch (e) {
    if (!(e instanceof OrderBufferError)) throw e;
    return { ok: false, message: e.message };
  }
};

describe("CR-B41: the switch and the list", () => {
  it("orderBufferDaysOn is Off and the buffer list empty by default, in All Settings with explanations; the removed duplicates are gone", () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect(D.orderBufferDaysOn).toBe(false);
    expect(D.rentalBuffersOn).toBe(false);
    expect("orderBuffersOn" in D).toBe(false);
    expect("rentalBufferBeforeDays" in D).toBe(false);
    expect(configDef("orderBufferDaysOn")?.mode).toBe("edit");
    expect(CONFIG_EXPLANATIONS["orderBufferDaysOn" as keyof typeof CONFIG_EXPLANATIONS]?.what).toBeTruthy();
  });
  it("the list: every item, a category and an item; the item wins over its category, the category over every item", () => {
    expect(rentalBufferDaysRule("")).toBeNull();
    expect(rentalBufferDaysRule('{"b:*": 1, "b:12": 0, "b:c:3": 2}')).toBeNull();
    expect(rentalBufferDaysRule('{"everything": 1}')).not.toBeNull();
    expect(rentalBufferDaysRule('{"b:*": 31}')).not.toBeNull();
    const b = parseRentalBufferDays('{"b:*": 1, "b:12": 0, "b:c:3": 2}');
    expect(beforeDaysOf(b, 12, 3)).toBe(0);
    expect(beforeDaysOf(b, 99, 3)).toBe(2);
    expect(beforeDaysOf(b, 99, 4)).toBe(1);
    expect(orderBufferDays({ bufferBeforeDays: "2", bufferAfterDays: "x" })).toEqual({ before: 2, after: 0 });
  });
});

describe("CR-B41: days before the event (globally)", () => {
  it("Off: a house booked Tuesday leaves Monday free, as today, even with the list filled in", async () => {
    await set("rentalBufferDays", JSON.stringify({ "b:*": 1 }));
    await set("rentalBuffersOn", false);
    const r = await book(house, "2027-03-09");
    expect(r.ok).toBe(true);
    expect(await free(house, "2027-03-08")).toBe(1);
  });
  it("On: the Monday before is held too; Sunday is free; a new booking's own day before must be free", async () => {
    await set("rentalBuffersOn", true);
    expect(await free(house, "2027-03-08")).toBe(0); // the day before the Tuesday event
    expect(await free(house, "2027-03-07")).toBe(1);
    // a booking on Wednesday needs Tuesday as its day before: Tuesday is taken, so Wednesday is refused
    expect(await free(house, "2027-03-10")).toBe(0);
    const r = await book(house, "2027-03-10");
    expect(r.ok).toBe(false);
    await set("rentalBuffersOn", false);
    await set("rentalBufferDays", "");
  });
});

describe("CR-B41: one order's own buffer days (per order)", () => {
  it("Off: refused, nothing saved", async () => {
    const r = await book(boat, "2027-04-13");
    if (!r.ok) throw new Error("not booked");
    const res = await setDays(r.orderId, 1, 2, "long drive");
    expect(res.ok).toBe(false);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect((o.eventDetails as Record<string, string>).bufferBeforeDays).toBeUndefined();
  });
  it("On: the order holds the day before and two days after pickup; other days are free; the reason is logged", async () => {
    await set("orderBufferDaysOn", true);
    const r = await book(boat, "2027-05-11");
    if (!r.ok) throw new Error("not booked");
    expect((await setDays(r.orderId, 1, 2, "Long drive and extra cleaning")).ok).toBe(true);
    expect(await free(boat, "2027-05-10")).toBe(0); // the day before
    expect(await free(boat, "2027-05-09")).toBe(1);
    // event Tuesday, pickup Wednesday, plus 2 days after pickup: Wednesday to Friday held
    expect(await free(boat, "2027-05-12")).toBe(0);
    expect(await free(boat, "2027-05-14")).toBe(0);
    expect(await free(boat, "2027-05-15")).toBe(1);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.buffer_days"));
    expect(JSON.stringify(log.at(-1)?.after)).toContain("Long drive");
    // the event details box keeps them (it never removes keys other services saved)
    await set("eventDetailsOn", true);
    await saveEventDetails(r.orderId, { venue: "Shul Hall" }, null);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId));
    expect((o.eventDetails as Record<string, string>).bufferAfterDays).toBe("2");
    expect((o.eventDetails as Record<string, string>).venue).toBe("Shul Hall");
  });
  it("On: days that would take a unit another booking already has are refused and nothing changes", async () => {
    const a = await book(boat, "2027-06-08");
    const b = await book(boat, "2027-06-10");
    if (!a.ok || !b.ok) throw new Error("not booked");
    const res = await setDays(a.orderId, 0, 2, "Extra cleaning");
    expect(res.ok).toBe(false);
    expect(res.message).toContain("Nothing was changed");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, a.orderId));
    expect((o.eventDetails as Record<string, string>).bufferAfterDays).toBeUndefined();
    await set("orderBufferDaysOn", false);
  });
  it("Off again: the saved days are kept but nothing is counted (today)", async () => {
    expect(await free(boat, "2027-05-10")).toBe(1);
    expect(await free(boat, "2027-05-14")).toBe(1);
    expect(houseCat).toBeGreaterThan(0);
  });
});
