import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan (Website-First p.6, inventory: date-range blocks, Dec 3, 2026), migration 0137. The Owner blocks some of an
   item's units for a range of days; they count as out only while the switch stockBlocksOn is on (default Off = as today). */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (who.role !== "owner") throw new Error("NEXT_REDIRECT");
    return { userId: null, role: "owner", name: "Owner" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT ${u}`); } }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { checkBookable, getUsage, usedOn } from "@/lib/availability";
import { addStockBlock, currentStockBlocks, endStockBlock, stockBlockProblem } from "@/lib/stock-blocks";
import { addStockBlockAction } from "@/app/admin/(app)/units/actions";

let castle = 0;
const DAY = "2027-05-11"; // a Tuesday

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
});

describe("blocked dates take units out of stock (switch, migration 0137)", () => {
  it("Off by default: a saved block does not change stock", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stockBlocksOn).toBe(false);
    const r = await addStockBlock({ productId: castle, qty: 2, fromDate: "2027-05-10", toDate: "2027-05-12", reason: "Repair" }, null);
    expect(r.ok).toBe(true);
    expect(await checkBookable(castle, 3, DAY)).toBe(3);
  });
  it("On: blocked units can't be booked on any blocked day; outside the range stock is full", async () => {
    await saveSetting("stockBlocksOn" as never, true as never);
    try {
      expect(await checkBookable(castle, 3, DAY)).toBe(1);
      expect(await checkBookable(castle, 3, "2027-05-13")).toBe(3);
      const u = await getUsage("2027-05-09", "2027-05-13", [castle]);
      expect(["2027-05-09", "2027-05-10", "2027-05-11", "2027-05-12", "2027-05-13"].map((d) => usedOn(u, castle, d))).toEqual([0, 2, 2, 2, 0]);
      // a block for another item does not touch this one
      expect((await getUsage(DAY, DAY, [castle + 999])).size).toBe(0);
    } finally {
      await saveSetting("stockBlocksOn" as never, false as never);
    }
  });
  it("ending a block gives the units back; the row stays, and both steps are in the Activity log", async () => {
    await saveSetting("stockBlocksOn" as never, true as never);
    try {
      const [b] = await currentStockBlocks("2027-05-01");
      expect(await endStockBlock(b.id, null)).toBe(true);
      expect(await endStockBlock(b.id, null)).toBe(false);
      expect(await checkBookable(castle, 3, DAY)).toBe(3);
      expect((await db.select().from(schema.stockBlocks).where(eq(schema.stockBlocks.id, b.id))).length).toBe(1);
      const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "product"), eq(schema.auditLog.entityId, String(castle))));
      expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["stock.block_added", "stock.block_ended"]));
    } finally {
      await saveSetting("stockBlocksOn" as never, false as never);
    }
  });
  it("never blocks units a booking already has: the same locks and count as a booking (works for items without units)", async () => {
    const day = "2027-06-15";
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: day, pickupDate: "2027-06-16", subtotalCents: 20000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle, qty: 2, unitPriceCents: 10000 });
    const refused = await addStockBlock({ productId: castle, qty: 2, fromDate: day, toDate: day, reason: "Repair" }, null);
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.message).toMatch(/Only 1 can be blocked/);
    const ok = await addStockBlock({ productId: castle, qty: 1, fromDate: day, toDate: day, reason: "Repair" }, null);
    expect(ok.ok).toBe(true);
    await saveSetting("stockBlocksOn" as never, true as never);
    try {
      expect(await checkBookable(castle, 3, day)).toBe(0);
      expect((await addStockBlock({ productId: castle, qty: 1, fromDate: day, toDate: day, reason: "Repair" }, null)).ok).toBe(false);
    } finally {
      await saveSetting("stockBlocksOn" as never, false as never);
    }
    expect(await checkBookable(castle, 3, day)).toBe(1); // Off: the block does not change stock
  });
  it("checks the form and is Owner only", async () => {
    expect(stockBlockProblem({ productId: castle, qty: 0, fromDate: DAY, toDate: DAY, reason: "x" })).toMatch(/how many/);
    expect(stockBlockProblem({ productId: castle, qty: 1, fromDate: DAY, toDate: "2027-05-01", reason: "x" })).toMatch(/before the first/);
    expect(stockBlockProblem({ productId: castle, qty: 1, fromDate: DAY, toDate: DAY, reason: " " })).toMatch(/reason/);
    const f = new FormData();
    for (const [k, v] of Object.entries({ productId: String(castle), qty: "1", fromDate: DAY, toDate: DAY, reason: "Private use" })) f.set(k, v);
    who.role = "secretary";
    const before = (await db.select().from(schema.stockBlocks)).length;
    await expect(addStockBlockAction(f)).rejects.toThrow("NEXT_REDIRECT");
    expect((await db.select().from(schema.stockBlocks)).length).toBe(before);
    who.role = "owner";
    await expect(addStockBlockAction(f)).rejects.toThrow(/Blocked%20dates%20saved|Blocked\+dates\+saved|m=/);
    expect((await db.select().from(schema.stockBlocks)).length).toBe(before + 1);
  });
});

describe("Main's audit (Dec 3, 2026): a block checks its last day, without cleaning days", () => {
  it("a block's last day counts: refused when the last unit is out that day", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Boats", sortOrder: 9, active: true }).returning();
    const boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Last Day Boat", priceCents: 1, quantity: 1, active: true, sortOrder: 9 }).returning())[0].id;
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-12-12", pickupDate: "2027-12-13", subtotalCents: 1 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: boat, qty: 1, unitPriceCents: 1 });
    const r = await addStockBlock({ productId: boat, qty: 1, fromDate: "2027-12-10", toDate: "2027-12-12", reason: "Repair" }, null);
    expect(r.ok).toBe(false);
    // the day after the block is not checked: a booking delivered then does not stop a block ending the day before
    expect((await addStockBlock({ productId: boat, qty: 1, fromDate: "2027-12-09", toDate: "2027-12-11", reason: "Repair" }, null)).ok).toBe(true);
  });
  it("cleaning days after a booking's pickup do not stretch a block", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Slides", sortOrder: 10, active: true }).returning();
    const slide = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Buffer Slide", priceCents: 1, quantity: 1, active: true, sortOrder: 10 }).returning())[0].id;
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-11-05", pickupDate: "2027-11-06", subtotalCents: 1 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: slide, qty: 1, unitPriceCents: 1 });
    await saveSetting("rentalBuffersOn" as never, true as never);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [slide]: 3 }) as never);
    try {
      expect((await addStockBlock({ productId: slide, qty: 1, fromDate: "2027-11-01", toDate: "2027-11-03", reason: "Repair" }, null)).ok).toBe(true);
    } finally {
      await saveSetting("rentalBuffersOn" as never, false as never);
      await saveSetting("rentalBufferDays" as never, "" as never);
    }
  });
});
