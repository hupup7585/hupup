import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-16 (Website-First p6 §5; plan item 8): "With 2 blowers and 3 houses that each need a blower, a third house
 * on the same day is refused for no blower." Switch accessoryStockCheck, Off = today.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { db, schema } from "@/lib/db";
import { checkBookable, getUsage, usedOn } from "@/lib/availability";
import { createOrderWithItems, editOrderItems, type ReserveResult } from "@/lib/orders";
import { lockStock } from "@/lib/stock-lock";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { accessoryNeedsRule, parseAccessoryNeeds } from "@/lib/accessory-stock";

let house = 0;
let blower = 0;
let boat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [a] = await db.insert(schema.categories).values({ name: "Blowers", ivrDigit: 7, sortOrder: 7, active: true }).returning();
  const [b] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  blower = (await db.insert(schema.products).values({ categoryId: a.id, name: "Blower", priceCents: 1000, quantity: 2, active: true }).returning())[0].id;
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House", priceCents: 20000, quantity: 3, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: b.id, name: "Paddle Boat", priceCents: 6000, quantity: 10, active: true }).returning())[0].id;
  await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
});

const next = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const book = (items: { productId: number; qty: number }[], date: string): Promise<ReserveResult> =>
  createOrderWithItems({ items, eventDate: date, pickupDate: next(date), channel: "POS", status: "CONFIRMED" });
const on = (v: boolean) => saveSetting("accessoryStockCheck" as never, v as never);

describe("WF-16: accessories that are limited stock (accessoryStockCheck, Off = today)", () => {
  it("is an Admin switch, Off to start, with an empty needs list and a checked format", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).accessoryStockCheck).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).accessoryNeeds).toBe("");
    expect(configDefs().find((d) => d.key === "accessoryStockCheck")?.mode).toBe("edit");
    expect(accessoryNeedsRule("")).toBeNull();
    expect(accessoryNeedsRule('{"12": [{"accessoryProductId": 30, "qtyPerUnit": 1}]}')).toBeNull();
    expect(accessoryNeedsRule("blowers")).not.toBeNull();
    expect(accessoryNeedsRule('{"12": [{"accessoryProductId": 12}]}')).not.toBeNull();
    expect([...parseAccessoryNeeds('{"5": [{"accessoryProductId": 6, "qtyPerUnit": 2}, {"accessoryProductId": 6}]}')]).toEqual([[5, [{ accessoryProductId: 6, qtyPerUnit: 3 }]]]);
    expect(parseAccessoryNeeds("not json").size).toBe(0);
  });

  it("Off: identical availability and booking results with the needs filled in", async () => {
    await on(false);
    const day = "2027-12-20";
    const before = await getUsage(day, next(day));
    expect(await checkBookable(house, 3, day, db, next(day))).toBe(3);
    expect(await lockStock(db as never, [house])).toEqual([house]);
    for (let n = 0; n < 3; n++) expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    // the blowers are untouched: both still free, nothing counted for them
    const usage = await getUsage(day, next(day));
    expect(usage.get(blower)).toBeUndefined();
    expect(usedOn(usage, house, day)).toBe(3);
    expect(before.get(blower)).toBeUndefined();
    expect(await checkBookable(blower, 2, day, db, next(day))).toBe(2);
    // the same with the needs emptied
    await saveSetting("accessoryNeeds" as never, "" as never);
    expect(JSON.stringify([...(await getUsage(day, next(day)))].map(([k, v]) => [k, [...v]]))).toBe(JSON.stringify([...usage].map(([k, v]) => [k, [...v]])));
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
  });

  it("On: 2 blowers, 3 houses: two bookings fit on Dec 11, 2027, the third is refused with the reason", async () => {
    await on(true);
    const day = "2027-12-11";
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    expect(await checkBookable(house, 3, day, db, next(day))).toBe(0);
    const third = await book([{ productId: house, qty: 1 }], day);
    expect(third.ok).toBe(false);
    if (!third.ok && third.reason === "unavailable") {
      expect(third.message).toBe("No blower free on Dec 11");
      expect(third.free).toBe(0);
    } else throw new Error("expected unavailable");
    // the blowers show as used (Stock by Day, every check that reads getUsage)
    expect(usedOn(await getUsage(day, next(day)), blower, day)).toBe(2);
    // a blower on its own is refused that day too
    expect((await book([{ productId: blower, qty: 1 }], day)).ok).toBe(false);
    // the pickup day frees the blowers, like any item
    expect(await checkBookable(blower, 2, next(day), db, next(next(day)))).toBe(2);
  });

  it("On: another day is fine, and a booking of 3 at once is refused whole", async () => {
    await on(true);
    expect((await book([{ productId: house, qty: 2 }], "2027-12-14")).ok).toBe(true);
    const r = await book([{ productId: house, qty: 3 }, { productId: boat, qty: 1 }], "2027-12-16");
    expect(r.ok).toBe(false);
    if (!r.ok && r.reason === "unavailable") {
      expect(r.message).toBe("Not enough blower free on Dec 16 (2 free, 3 needed)");
      expect(r.free).toBe(2);
    }
    // nothing of the refused booking was kept
    expect(usedOn(await getUsage("2027-12-16", "2027-12-17"), boat, "2027-12-16")).toBe(0);
  });

  it("On: a direct booking of a blower counts against the houses", async () => {
    await on(true);
    const day = "2027-12-15";
    expect((await book([{ productId: blower, qty: 1 }], day)).ok).toBe(true);
    expect(await checkBookable(house, 3, day, db, next(day))).toBe(1);
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    const r = await book([{ productId: house, qty: 1 }], day);
    expect(r.ok === false && r.reason === "unavailable" && r.message).toBe("No blower free on Dec 15");
  });

  it("On: editing an order to more houses than blowers is refused and the order stays as it was", async () => {
    await on(true);
    const day = "2027-12-17";
    const r = await book([{ productId: house, qty: 1 }], day);
    if (!r.ok) throw new Error("not booked");
    const e = await editOrderItems(r.orderId, { items: [{ productId: house, qty: 3 }], eventDate: day, pickupDate: next(day) });
    expect(e.ok === false && e.reason === "unavailable" && e.message).toBe("Not enough blower free on Dec 17 (2 free, 3 needed)");
    expect(usedOn(await getUsage(day, next(day)), house, day)).toBe(1);
    expect((await editOrderItems(r.orderId, { items: [{ productId: house, qty: 2 }], eventDate: day, pickupDate: next(day) })).ok).toBe(true);
  });

  it("On: the blowers are locked with the houses, in id order", async () => {
    await on(true);
    expect(await lockStock(db as never, [house])).toEqual([blower, house].sort((a, b) => a - b));
    expect(await lockStock(db as never, [boat])).toEqual([boat]);
    await on(false);
  });
});
