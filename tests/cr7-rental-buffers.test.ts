import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan CR-7 (Complete Rental p7; plan item 10): "A 1-day cleaning buffer on paddle boats blocks the day after pickup
 * too." Switch rentalBuffersOn, Off = today. A unit picked up on day D stays unavailable through D+N.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { db, schema } from "@/lib/db";
import { checkBookable, getUsage, usedOn } from "@/lib/availability";
import { createOrderWithItems, type ReserveResult } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { parseRentalBufferDays, rentalBufferDaysRule, bufferDaysOf } from "@/lib/rental-buffers";

let boat = 0;
let boatWeekend = 0;
let house = 0;
let blower = 0;
let boatsCat = 0;
beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [a] = await db.insert(schema.categories).values({ name: "Blowers", ivrDigit: 7, sortOrder: 7, active: true }).returning();
  boatsCat = b.id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat", priceCents: 6000, quantity: 2, active: true }).returning())[0].id;
  // a second listing of the same boats (one stock group): it sees the buffer days too
  boatWeekend = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat Weekend", priceCents: 9000, quantity: 2, active: true, stockGroup: "boats" }).returning())[0].id;
  await db.update(schema.products).set({ stockGroup: "boats" }).where((await import("drizzle-orm")).eq(schema.products.id, boat));
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  blower = (await db.insert(schema.products).values({ categoryId: a.id, name: "Blower", priceCents: 1000, quantity: 1, active: true }).returning())[0].id;
  await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
});

const next = (d: string, n = 1) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const book = (items: { productId: number; qty: number }[], date: string): Promise<ReserveResult> =>
  createOrderWithItems({ items, eventDate: date, pickupDate: next(date), channel: "POS", status: "CONFIRMED" });
const on = (v: boolean) => saveSetting("rentalBuffersOn" as never, v as never);
const free = (id: number, qty: number, day: string) => checkBookable(id, qty, day, db, next(day));
const dump = (m: Awaited<ReturnType<typeof getUsage>>) => JSON.stringify([...m].sort((x, y) => x[0] - y[0]).map(([k, v]) => [k, [...v].sort()]));

describe("CR-7: cleaning or turnaround days after pickup (rentalBuffersOn, Off = today)", () => {
  it("is an Admin switch, Off to start, with an empty list and a checked format", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).rentalBuffersOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).rentalBufferDays).toBe("");
    expect(configDefs().find((d) => d.key === "rentalBuffersOn")?.mode).toBe("edit");
    expect(rentalBufferDaysRule("")).toBeNull();
    expect(rentalBufferDaysRule('{"12": 1, "c:3": 2}')).toBeNull();
    expect(rentalBufferDaysRule('{"12": -1}')).not.toBeNull();
    expect(rentalBufferDaysRule('{"boats": 1}')).not.toBeNull();
    const b = parseRentalBufferDays('{"12": 0, "c:3": 2}');
    expect(bufferDaysOf(b, 12, 3)).toBe(0); // the item's own 0 wins over its category
    expect(bufferDaysOf(b, 13, 3)).toBe(2);
    expect(bufferDaysOf(b, 13, 4)).toBe(0);
  });

  it("Off: identical availability and booking results with the days filled in", async () => {
    await on(false);
    const day = "2027-06-07";
    expect((await book([{ productId: boat, qty: 2 }], day)).ok).toBe(true);
    const filled = await getUsage(day, next(day, 3));
    expect(await free(boat, 2, next(day))).toBe(2); // the pickup day is free, as today
    expect(await free(boatWeekend, 2, next(day))).toBe(2);
    await saveSetting("rentalBufferDays" as never, "" as never);
    expect(dump(await getUsage(day, next(day, 3)))).toBe(dump(filled));
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
    expect((await book([{ productId: boat, qty: 2 }], next(day))).ok).toBe(true);
  });

  it("On: a 1-day buffer on paddle boats blocks the day after pickup too; the second day after is free; others unaffected", async () => {
    await on(true);
    const day = "2027-06-14"; // pickup 06-15
    expect((await book([{ productId: boat, qty: 2 }], day)).ok).toBe(true);
    const usage = await getUsage(day, next(day, 3));
    expect(usedOn(usage, boat, next(day))).toBe(2); // pickup day held
    expect(usedOn(usage, boat, next(day, 2))).toBe(2); // the day after pickup held (not counted twice)
    expect(usage.get(boat)?.get(next(day, 2))?.buffer).toBe(2);
    expect(usedOn(usage, boat, next(day, 3))).toBe(0);
    expect(await free(boat, 2, next(day))).toBe(0);
    expect(await free(boat, 2, next(day, 2))).toBe(0);
    expect(await free(boatWeekend, 2, next(day, 2))).toBe(0); // the same boats under another listing (stock group)
    const r = await book([{ productId: boat, qty: 1 }], next(day, 2));
    expect(r.ok === false && r.reason).toBe("unavailable");
    expect(await free(boat, 2, next(day, 3))).toBe(2);
    expect((await book([{ productId: boat, qty: 2 }], next(day, 3))).ok).toBe(true);
    // other items: no buffer
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    expect(await free(house, 1, next(day))).toBe(1);
  });

  it("On: a new booking's own buffer days cannot run into a booking already made", async () => {
    await on(true);
    expect((await book([{ productId: boat, qty: 2 }], "2027-06-24")).ok).toBe(true);
    // 06-22, picked up 06-23, cleaning through 06-24: would need the boats taken on 06-24
    expect(await free(boat, 2, "2027-06-22")).toBe(0);
    expect((await book([{ productId: boat, qty: 1 }], "2027-06-22")).ok).toBe(false);
    // 06-21, picked up 06-22, cleaning through 06-23: fine
    expect((await book([{ productId: boat, qty: 2 }], "2027-06-21")).ok).toBe(true);
  });

  it("On: a whole category by c: and its id", async () => {
    await on(true);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [`c:${boatsCat}`]: 2 }) as never);
    const day = "2027-07-05"; // pickup 07-06, held through 07-08
    expect((await book([{ productId: boatWeekend, qty: 1 }], day)).ok).toBe(true);
    const u = await getUsage(day, next(day, 4), [boatWeekend]);
    expect([1, 2, 3, 4].map((n) => usedOn(u, boatWeekend, next(day, n)))).toEqual([1, 1, 1, 0]);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
  });

  it("No double count: buffers and accessories (WF-16) on at once count each unit once", async () => {
    await on(true);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1, [blower]: 1 }) as never);
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
    await saveSetting("accessoryStockCheck" as never, true as never);
    const day = "2027-08-02";
    expect((await book([{ productId: boat, qty: 1 }, { productId: house, qty: 1 }], day)).ok).toBe(true);
    const u = await getUsage(day, next(day, 3));
    expect([0, 1, 2, 3].map((n) => usedOn(u, boat, next(day, n)))).toEqual([1, 1, 1, 0]);
    // the blower follows the house's days (its own buffer covers only its own bookings)
    expect([0, 1, 2].map((n) => usedOn(u, blower, next(day, n)))).toEqual([1, 0, 0]);
    expect([0, 1].map((n) => usedOn(u, house, next(day, n)))).toEqual([1, 0]);
    await saveSetting("accessoryStockCheck" as never, false as never);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
    await on(false);
  });
});
