import { describe, expect, it, vi } from "vitest";

/*
 * Abraham's Shabbes window (Nov 29, 2026): a link refused for Shabbes "will open again right after Shabbes ... and stay
 * open for one hour, until {end}". Board item 13 fixed the old +4 minutes stretching that hour. The new payment-link
 * timer (0bec9836) must not stretch it either: starting to pay, the add-3 button and a decline inside the hour.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { SHABBES_EXTRA_MINUTES, bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { addMinutesToHold, holdAfterDecline, holdAgain, holdForCardPage, keepHoldWhileActive, linkExpired } from "@/lib/late-payment";

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
function week(friday: string) {
  const candles = erevCandleLighting(friday)!;
  const opens = bookingLock(min(candles, 1)).opensAt!;
  return { candles, end: min(opens, -SHABBES_EXTRA_MINUTES) };
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function refusedLink() {
  const { candles, end } = week("2027-01-15");
  const refusedAt = min(candles, -5);
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: min(refusedAt, 8) } as never).returning();
  const c = (await paymentsClosed(refusedAt))!;
  await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt);
  return { id: o.id, until: c.until!, end };
}

describe("Deep check Nov 30 (06:15 merge, items 13 + 25): the one hour after Shabbes is never stretched by the payment-link timer", () => {
  it("'Agree and pay' 1 minute before {end}: the hold still ends at {end}", async () => {
    const { id, until } = await refusedLink();
    await keepHoldWhileActive([id], min(until, -2));
    await holdForCardPage([id], min(until, -1));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
    expect(await linkExpired([{ order: await order(id) }], min(until, 3))).toBe(true);
  });
  it("the add-3 button 40 seconds before {end} adds nothing past {end}", async () => {
    const { id, until } = await refusedLink();
    const r = await addMinutesToHold([id], new Date(until.getTime() - 40_000));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
    expect(r.ok).toBe(false);
  });
  it("a decline 2 minutes before {end} adds nothing past {end}", async () => {
    const { id, until } = await refusedLink();
    await holdAfterDecline([id], "dec-w1", min(until, -2));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
  });
  it("deep check Nov 30 03:00 Z26: 'Check availability again' 5 minutes before {end} holds only until {end}", async () => {
    const { id, until } = await refusedLink();
    const [c] = await db.insert(schema.categories).values({ name: `Bounce Z26 ${id}`, sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle Z26 ${id}`, priceCents: 15000, quantity: 3 }).returning();
    await db.insert(schema.orderItems).values({ orderId: id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    await db.update(schema.orders).set({ holdExpiresAt: min(until, -10) }).where(eq(schema.orders.id, id)); // its hold ran out inside the hour
    await holdAgain([id], id, min(until, -5));
    const o = await order(id);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(o.holdExpiresAt!.getTime()).toBe(until.getTime());
  });
});
