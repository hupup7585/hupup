import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-19 (Website-First p6 §5, p10 test 6; plan item 4): the switch blockPickupDay. Off (the starting value) =
 * Abraham's Nov 24, 2026 rule, the pickup day is free for a new booking. On = the pickup day counts against stock too,
 * on every channel (getUsage, bookableQty, checkBookable, the locked booking step, the stock view).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bookableQty, checkBookable, getUsage, lastHeldDay, pickupDateFor, pickupDayCounted, usedOn } from "@/lib/availability";
import { createOrderWithItems, reserveItem } from "@/lib/orders";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { stockView } from "@/lib/stock-view";
import { addStockBlock } from "@/lib/stock-blocks";

const SUN = "2027-09-12";
const MON = "2027-09-13";
const TUE = "2027-09-14";
const WED = "2027-09-15";
const FRI = "2027-09-10";
const SHABBOS = "2027-09-11";

let cat = 0;
async function item(name: string, quantity = 1) {
  return (await db.insert(schema.products).values({ categoryId: cat, name, priceCents: 10000, quantity, active: true }).returning())[0].id;
}
const setOn = (on: boolean) => saveSetting("blockPickupDay" as never, on as never);
const book = (productId: number, eventDate: string, qty = 1, channel: "POS" | "WEB" | "PHONE" = "POS") =>
  createOrderWithItems({ items: [{ productId, qty }], eventDate, channel, status: "CONFIRMED", paidCents: 0 });

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 3, sortOrder: 3, active: true }).returning())[0].id;
});

describe("WF-19 blockPickupDay switch", () => {
  it("is Off by default and listed in All Settings in Title Case", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).blockPickupDay).toBe(false);
    expect(configDef("blockPickupDay")?.label).toBe("Pickup Day Counts as Booked");
  });

  it("the dates: a Sunday booking is picked up Monday, a Friday booking Sunday (no Shabbos pickup)", async () => {
    const st = await getSettings();
    expect(pickupDateFor(SUN, st)).toBe(MON);
    expect(pickupDateFor(FRI, st)).toBe(SUN);
  });

  it("acceptance: On, a Sunday booking of the only unit refuses Monday; Off, Monday is allowed (today)", async () => {
    const castle = await item("Castle Bounce House");
    await setOn(false);
    const sun = await book(castle, SUN);
    expect(sun.ok).toBe(true);

    // Off: exactly Abraham's Nov 24 rule
    expect(await checkBookable(castle, 1, MON)).toBe(1);
    const offUsage = await getUsage(SUN, MON, [castle]);
    expect(pickupDayCounted(offUsage)).toBe(false);
    expect(offUsage.get(castle)?.get(MON)).toMatchObject({ pickup: 1, event: 0, between: 0, held: 0 });
    expect(offUsage.get(castle)?.get(MON)?.pickupHeld).toBeUndefined();
    expect(usedOn(offUsage, castle, MON)).toBe(0);

    // On: Monday is taken by the Sunday booking's pickup, on every channel
    await setOn(true);
    expect(await checkBookable(castle, 1, MON)).toBe(0);
    const onUsage = await getUsage(SUN, MON, [castle]);
    expect(pickupDayCounted(onUsage)).toBe(true);
    expect(onUsage.get(castle)?.get(MON)).toMatchObject({ pickup: 1, pickupHeld: 1 });
    expect(usedOn(onUsage, castle, MON)).toBe(1);
    for (const channel of ["POS", "WEB", "PHONE"] as const) {
      const r = await book(castle, MON, 1, channel);
      expect(r.ok, channel).toBe(false);
      if (!r.ok) expect(r.reason).toBe("unavailable");
    }
    // the day after the pickup is free either way
    expect(await checkBookable(castle, 1, TUE)).toBe(1);
    // the display "last held day" is unchanged
    expect(lastHeldDay(SUN, MON)).toBe(SUN);

    // Off again: Monday is bookable, as today
    await setOn(false);
    const mon = await book(castle, MON);
    expect(mon.ok).toBe(true);
  });

  it("a new booking checks its own pickup day while On (a Sunday booking runs into a Monday booking)", async () => {
    const slide = await item("Water Slide");
    await setOn(false);
    expect((await book(slide, MON)).ok).toBe(true);
    await setOn(true);
    expect(await checkBookable(slide, 1, SUN)).toBe(0);
    expect(bookableQty(1, await getUsage(SUN, MON, [slide]), slide, SUN)).toBe(0);
    await setOn(false);
    expect(await checkBookable(slide, 1, SUN)).toBe(1);
    expect(bookableQty(1, await getUsage(SUN, MON, [slide]), slide, SUN)).toBe(1);
  });

  it("a Friday booking (picked up Sunday) holds Friday and Shabbos; On it holds Sunday too", async () => {
    const combo = await item("Combo Bounce House");
    await setOn(false);
    expect((await book(combo, FRI)).ok).toBe(true);
    const u = await getUsage(FRI, MON, [combo]);
    expect(usedOn(u, combo, FRI)).toBe(1);
    expect(usedOn(u, combo, SHABBOS)).toBe(1);
    expect(usedOn(u, combo, SUN)).toBe(0);
    expect(await checkBookable(combo, 1, SUN)).toBe(1);

    await setOn(true);
    const v = await getUsage(FRI, MON, [combo]);
    expect(usedOn(v, combo, SHABBOS)).toBe(1);
    expect(usedOn(v, combo, SUN)).toBe(1);
    expect(usedOn(v, combo, MON)).toBe(0);
    expect(await checkBookable(combo, 1, SUN)).toBe(0);
    expect(await checkBookable(combo, 1, MON)).toBe(1);
    await setOn(false);
  });

  it("On with cleaning days after pickup: the pickup day is counted once, the buffer day after it", async () => {
    const boat = await item("Paddle Boat", 10);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
    await saveSetting("rentalBuffersOn" as never, true as never);
    await setOn(false);
    expect((await book(boat, SUN, 3)).ok).toBe(true);
    const off = await getUsage(SUN, WED, [boat]);
    // Off + buffer (CR-7): pickup day and one day after held by the buffer
    expect([SUN, MON, TUE, WED].map((d) => usedOn(off, boat, d))).toEqual([3, 3, 3, 0]);
    expect(off.get(boat)?.get(MON)?.buffer).toBe(3);

    await setOn(true);
    const on = await getUsage(SUN, WED, [boat]);
    // On + buffer: the booking holds Monday, the buffer Tuesday; never 6 on Monday
    expect([SUN, MON, TUE, WED].map((d) => usedOn(on, boat, d))).toEqual([3, 3, 3, 0]);
    expect(on.get(boat)?.get(MON)?.pickupHeld).toBe(3);
    expect(on.get(boat)?.get(MON)?.buffer).toBeUndefined();
    expect(on.get(boat)?.get(TUE)?.buffer).toBe(3);
    expect(await checkBookable(boat, 10, MON)).toBe(7);

    // the stock view's Free matches the count with it On
    const view = await stockView(SUN, 4);
    const row = view.rows.find((r) => r.productId === boat)!;
    expect(row.days.map((c) => c.free)).toEqual([7, 7, 7, 10]);
    expect(row.days.map((c) => c.booked)).toEqual([3, 3, 3, 0]);

    await setOn(false);
    await saveSetting("rentalBuffersOn" as never, false as never);
    const view2 = await stockView(SUN, 4);
    expect(view2.rows.find((r) => r.productId === boat)!.days.map((c) => c.free)).toEqual([7, 10, 10, 10]);
  });

  it("the stock view shows the pickup day as not free while On (as today while Off)", async () => {
    const tent = await item("Party Tent");
    await setOn(false);
    expect((await book(tent, SUN)).ok).toBe(true);
    expect((await stockView(SUN, 2)).rows.find((r) => r.productId === tent)!.days.map((c) => c.free)).toEqual([0, 1]);
    await setOn(true);
    expect((await stockView(SUN, 2)).rows.find((r) => r.productId === tent)!.days.map((c) => c.free)).toEqual([0, 0]);
    await setOn(false);
  });

  it("On: a stock block checks only its own days (it has no pickup day)", async () => {
    const jumper = await item("Toddler Jumper");
    await setOn(false);
    expect((await book(jumper, TUE)).ok).toBe(true);
    await setOn(true);
    const r = await addStockBlock({ productId: jumper, qty: 1, fromDate: MON, toDate: MON, reason: "repair" }, null);
    expect(r.ok).toBe(true);
    await setOn(false);
  });

  it("the locked booking step reads the switch through its own transaction", async () => {
    const maze = await item("Obstacle Course");
    await setOn(false);
    expect((await book(maze, SUN)).ok).toBe(true);

    // reserveItem (one transaction) respects it
    await setOn(true);
    const r = await reserveItem({ productId: maze, qty: 1, eventDate: MON, channel: "PHONE", holdExpiresAt: new Date(Date.now() + 60_000) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unavailable");
    await setOn(false);

    // the setting changed inside a transaction is seen by checkBookable on that transaction (and is rolled back)
    const inside = await db
      .transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO app_settings (key, value) VALUES ('blockPickupDay', 'true'::jsonb) ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb`);
        const n = await checkBookable(maze, 1, MON, tx as never, TUE);
        throw Object.assign(new Error("rollback"), { n });
      })
      .catch((e: { n?: number }) => e.n);
    expect(inside).toBe(0);
    expect(await checkBookable(maze, 1, MON)).toBe(1);
    const ok = await reserveItem({ productId: maze, qty: 1, eventDate: MON, channel: "PHONE", holdExpiresAt: new Date(Date.now() + 60_000) });
    expect(ok.ok).toBe(true);
  });
});
