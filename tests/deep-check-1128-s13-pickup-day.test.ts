import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 28, 2026 S13 (Abraham, Nov 24, 2026, 11:11 PM / 11:14 PM, and Nov 28, 11:11 PM: "before it's picked
 * up"): every item is picked up in the morning, so the earlier booking's pickup day is bookable for a new customer from
 * the moment the earlier booking is made, in advance. Availability never waits for the driver to mark it picked up:
 * phone, website pay link and Admin all count it free that day, and the equipment units follow the same rule. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const mails: string[] = [];
vi.mock("@/lib/notify", () => ({ sendEmail: async (_t: string, s: string) => (mails.push(s), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable } from "@/lib/availability";
import { reserveItem } from "@/lib/orders";
import { claimIfStillFree } from "@/lib/late-payment";
import { assignUnits } from "@/lib/units";

const SUN = "2027-07-11"; // booking A: Sunday, picked up Monday morning
const MON = "2027-07-12"; // booking B: that Monday

describe("deep check Nov 28 S13: the pickup day is free for a new booking before the item is picked up", () => {
  it("A (Sunday, pickup Monday, delivered and NOT picked up yet); B for Monday is accepted everywhere and gets the unit", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 1, active: true }).returning();
    const [unit] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: "C1" }).returning();
    // A: booked well in advance, confirmed, its unit assigned, then delivered; the driver has not marked it picked up
    const [a] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: SUN, pickupDate: MON, subtotalCents: 10000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: a.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    expect((await assignUnits(a.id))?.missing ?? []).toEqual([]);
    await db.update(schema.orders).set({ status: "DELIVERED" }).where(eq(schema.orders.id, a.id));

    // the shared stock check (phone, New booking, the pay link and Admin all use it): the one castle is free on Monday
    expect(await checkBookable(p.id, 1, MON)).toBe(1);
    // ...but not on Sunday, A's own day
    expect(await checkBookable(p.id, 1, SUN)).toBe(0);

    // the phone path: B's hold for Monday is accepted
    const b = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: MON, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    expect(b.ok).toBe(true);
    if (!b.ok) return;

    // the website pay link / late payment path: B is still free for Monday while A is out
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, b.orderId));
    expect(await claimIfStillFree(b.orderId)).toBe(true);

    // confirmed: B gets the unit on Monday, no "equipment conflict" email, A's unit is not booked on its pickup day
    await db.update(schema.orders).set({ status: "CONFIRMED" }).where(eq(schema.orders.id, b.orderId));
    expect((await assignUnits(b.orderId))?.missing ?? []).toEqual([]);
    expect(mails).toEqual([]);
    const days = async (id: number) => (await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, id))).map((x) => [x.unitId, String(x.day).slice(0, 10)]);
    expect(await days(a.id)).toEqual([[unit.id, SUN]]);
    expect(await days(b.orderId)).toEqual([[unit.id, MON]]);
  });
});
