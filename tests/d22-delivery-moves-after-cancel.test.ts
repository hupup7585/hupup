import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 5:58 PM D22: a booking of two days (one payment group) carries its one delivery charge on day 1.
 * When staff cancel day 1 after both days were priced, day 2's pay link charged no delivery. Now day 2 (the new first
 * day, unpaid) is priced again with the charge. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));
vi.mock("@/lib/address-checks", async (orig) => ({ ...(await orig<typeof import("@/lib/address-checks")>()), noteAddressCheck: async () => undefined }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "KJ", feeCents: 1000, kind: "local" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensurePriced } from "@/lib/order-pricing";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("D22: the one delivery charge moves to the next day when day 1 is cancelled", () => {
  it("day 2's pay link charges delivery after day 1 is cancelled; a paid day is never re-priced", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Balloons", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 3 }).returning();
    const addr = "5 Forest Rd, Kiryas Joel, NY 10950";
    const day = async (date: string, pickup: string) => {
      const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: date, pickupDate: pickup, subtotalCents: 10000, deliveryAddress: addr, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
      return o.id;
    };
    const d1 = await day("2027-07-12", "2027-07-13");
    const d2 = await day("2027-07-19", "2027-07-20");
    await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d1));
    await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d2));
    expect(await ensurePriced(d1)).toBe(true);
    expect(await ensurePriced(d2)).toBe(true);
    expect((await get(d1)).deliveryFeeCents).toBeGreaterThan(0);
    expect((await get(d2)).deliveryFeeCents).toBe(0);
    const fee = (await get(d1)).deliveryFeeCents;
    // staff cancel day 1
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, d1));
    // day 2's pay link prices it: now the first day, it carries the one delivery charge
    expect(await ensurePriced(d2)).toBe(true);
    const after = await get(d2);
    expect(after.deliveryFeeCents).toBe(fee);
    expect(after.totalCents!).toBeGreaterThan(10000 + fee - 1);
    // priced again later: the same (never twice)
    expect(await ensurePriced(d2)).toBe(true);
    expect((await get(d2)).deliveryFeeCents).toBe(fee);
  });
});
