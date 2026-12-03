import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan (Main): four availability layers built by two sections must never count a unit twice when all are on:
 * Admin's stock blocks (stockBlocksOn) and spare units (stockBufferOn), Main's accessory stock (accessoryStockCheck)
 * and buffer days between rentals (rentalBuffersOn). Each adds its own units once; Off = nothing added.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { db, schema } from "@/lib/db";
import { getUsage, usedOn } from "@/lib/availability";
import { createOrderWithItems } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { addStockBlock } from "@/lib/stock-blocks";

let boat = 0;
let house = 0;
let blower = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Mixed", ivrDigit: 4, sortOrder: 4, active: true }).returning();
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 6000, quantity: 10, active: true }).returning())[0].id;
  house = (await db.insert(schema.products).values({ categoryId: c.id, name: "Bounce House", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  blower = (await db.insert(schema.products).values({ categoryId: c.id, name: "Blower", priceCents: 1000, quantity: 10, active: true }).returning())[0].id;
  await saveSetting("rentalBufferDays" as never, JSON.stringify({ [boat]: 1 }) as never);
  await saveSetting("accessoryNeeds" as never, JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
  await saveSetting("stockBuffers" as never, `${boat}: 2\n${blower}: 1` as never);
});

const DAY = "2027-09-14"; // a Tuesday
const used = async (id: number, day: string) => usedOn(await getUsage(day, day, [id]), id, day);
async function all(on: boolean) {
  for (const k of ["stockBlocksOn", "stockBufferOn", "accessoryStockCheck", "rentalBuffersOn"]) await saveSetting(k as never, on as never);
}

describe("stock layers together: each unit counted once", () => {
  it("off: only the bookings count", async () => {
    const b = await createOrderWithItems({ items: [{ productId: boat, qty: 3 }], eventDate: DAY, channel: "POS", status: "CONFIRMED", paidCents: 0 });
    const h = await createOrderWithItems({ items: [{ productId: house, qty: 2 }], eventDate: DAY, channel: "POS", status: "CONFIRMED", paidCents: 0 });
    expect(b.ok && h.ok).toBe(true);
    await all(false);
    const r = await addStockBlock({ productId: boat, qty: 1, fromDate: DAY, toDate: DAY, reason: "torn seat" }, null);
    expect(r.ok).toBe(true);
    expect(await used(boat, DAY)).toBe(3);
    expect(await used(blower, DAY)).toBe(0);
  });

  it("all on: boats = 3 booked + 1 blocked + 2 spare; blowers = 2 for the houses + 1 spare; nothing twice", async () => {
    await all(true);
    expect(await used(boat, DAY)).toBe(3 + 1 + 2);
    expect(await used(blower, DAY)).toBe(2 + 1);
    expect(await used(house, DAY)).toBe(2);
  });

  it("all on, the day after pickup: the boats' buffer day counts once, with the spare units, not the block", async () => {
    const usage = await getUsage(DAY, "2027-09-20", [boat]);
    const days = [...(usage.get(boat)?.keys() ?? [])].sort();
    const after = days.find((d) => d > DAY && usedOn(usage, boat, d) > 2);
    // the buffer adds the 3 booked boats on their buffer day; the 2 spare units are there every day; the block is not
    expect(after, JSON.stringify(days.map((d) => [d, usedOn(usage, boat, d)]))).toBeTruthy();
    expect(usedOn(usage, boat, after!)).toBe(3 + 2);
    await all(false);
  });
});
