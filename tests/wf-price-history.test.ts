import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-6-1 (Website-First p.7, Dec 3, 2026), migration 0138: every catalog price change is kept (history, always
   on, audit only); with the switch priceHistoryOn (default Off) the Owner schedules a price that starts on a later day. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: 7, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`NEXT_REDIRECT ${decodeURIComponent(u)}`); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { applyDuePrices, cancelScheduledPrice, recentPriceChanges, schedulePrice, upcomingPrices } from "@/lib/product-prices";
import { schedulePriceAction } from "@/app/admin/(app)/catalog/actions";
import { todayISO, addDays } from "@/lib/dates";

let castle = 0;
let orderId = 0;
const price = async () => (await db.select().from(schema.products).where(eq(schema.products.id, castle)))[0].priceCents;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-08-03", pickupDate: "2027-08-04", subtotalCents: 20000, totalCents: 20000 }).returning();
  orderId = o.id;
  await db.insert(schema.orderItems).values({ orderId, productId: castle, qty: 1, unitPriceCents: 20000 });
});

describe("price history and scheduled prices (WF-6-1)", () => {
  it("Off by default: a price can't be scheduled and due prices are never applied", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).priceHistoryOn).toBe(false);
    const r = await schedulePrice({ productId: castle, priceCents: 25000, effectiveFrom: addDays(todayISO(), 5), reason: "Season" }, 7);
    expect(r.ok).toBe(false);
    await db.insert(schema.productPrices).values({ productId: castle, priceCents: 1, effectiveFrom: todayISO(), reason: "test" });
    expect(await applyDuePrices()).toBe(0);
    expect(await price()).toBe(20000);
  });
  it("On: scheduling checks the day and reason; a future price waits; the due one is applied once, old orders keep theirs", async () => {
    await saveSetting("priceHistoryOn" as never, true as never);
    try {
      // tidy the stray row from the Off test so it does not apply now
      await db.update(schema.productPrices).set({ cancelledAt: new Date() }).where(eq(schema.productPrices.priceCents, 1));
      expect((await schedulePrice({ productId: castle, priceCents: 25000, effectiveFrom: todayISO(), reason: "x" }, 7)).ok).toBe(false);
      expect((await schedulePrice({ productId: castle, priceCents: 25000, effectiveFrom: addDays(todayISO(), 3), reason: " " }, 7)).ok).toBe(false);
      const later = await schedulePrice({ productId: castle, priceCents: 25000, effectiveFrom: addDays(todayISO(), 3), reason: "New season" }, 7);
      expect(later.ok).toBe(true);
      expect((await upcomingPrices()).map((u) => u.priceCents)).toEqual([25000]);
      expect(await applyDuePrices()).toBe(0);
      expect(await price()).toBe(20000);
      // on its day
      expect(await applyDuePrices(addDays(todayISO(), 3))).toBe(1);
      expect(await price()).toBe(25000);
      expect(await applyDuePrices(addDays(todayISO(), 3))).toBe(0);
      const [item] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
      expect(item.unitPriceCents).toBe(20000);
      const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(castle)));
      expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["catalog.price_scheduled", "catalog.price_changed"]));
      expect((await recentPriceChanges()).some((r) => r.priceCents === 25000)).toBe(true);
    } finally {
      await saveSetting("priceHistoryOn" as never, false as never);
    }
  });
  it("a scheduled price can be cancelled before its day; the row is kept", async () => {
    await saveSetting("priceHistoryOn" as never, true as never);
    try {
      const f = new FormData();
      for (const [k, v] of Object.entries({ productId: String(castle), price: "$300.00", effectiveFrom: addDays(todayISO(), 10), reason: "Test" })) f.set(k, v);
      await expect(schedulePriceAction(f)).rejects.toThrow("New price scheduled");
      const [u] = await upcomingPrices();
      expect(u.priceCents).toBe(30000);
      expect(await cancelScheduledPrice(u.id, 7)).toBe(true);
      expect(await cancelScheduledPrice(u.id, 7)).toBe(false);
      expect(await upcomingPrices()).toEqual([]);
      expect((await db.select().from(schema.productPrices).where(eq(schema.productPrices.id, u.id))).length).toBe(1);
    } finally {
      await saveSetting("priceHistoryOn" as never, false as never);
    }
  });
});
