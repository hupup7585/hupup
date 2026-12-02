import { describe, expect, it, vi, beforeAll } from "vitest";

/* Deep check Nov 30 5:58 PM D4: choosing a nearest-date option on a pay link refused for Shabbos held the day for the
 * full link hold even inside the one hour after Shabbos, so the hold ran past {end} (Z26 capped only a new day). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { erevCandleLighting } from "@/lib/jewish-calendar";
import { chooseLinkOption } from "@/lib/late-payment";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

describe("D4: a pay-link option chosen inside the hour after Shabbos", () => {
  it("the day it goes on is held only until {end}, never past it", async () => {
    const candles = erevCandleLighting("2027-01-15")!;
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 3, active: true, sizeOrder: 1 } as never).returning();
    const [big] = await db.insert(schema.products).values({ categoryId: c.id, name: "Big Castle", priceCents: 20000, quantity: 3, active: true, sizeOrder: 2 } as never).returning();
    const [slide] = await db.insert(schema.products).values({ categoryId: c.id, name: "Slide", priceCents: 9000, quantity: 3, active: true }).returning();
    const refusedAt = min(candles, -5);
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "ADMIN", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 9000, holdExpiresAt: min(refusedAt, 8), linkRemoved: [{ productId: castle.id, qty: 1, eventDate: "2027-03-01", name: "Castle" }] } as never)
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: slide.id, qty: 1, unitPriceCents: 9000 });
    const closed = (await paymentsClosed(refusedAt))!;
    await holdRefusedLinkForShabbes([o.id], closed.until!, refusedAt);
    const end = closed.until!;
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].holdExpiresAt!.getTime()).toBe(end.getTime());
    // 5 minutes before {end} the customer picks the next size up for the same day (the link hold is 10+ minutes)
    const { removedWithOptions } = await import("@/lib/late-payment");
    const opt = (await removedWithOptions(o.id))[0].options.find((x) => x.kind === "bigger")!;
    expect(opt.productId).toBe(big.id);
    expect(await chooseLinkOption(o.id, 0, big.id, "2027-03-01", min(end, -5))).toBe(true);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.holdExpiresAt!.getTime()).toBeLessThanOrEqual(end.getTime());
    expect(after.holdExpiresAt!.getTime()).toBeGreaterThan(min(end, -5).getTime());
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    expect(items.map((i) => i.productId).sort()).toEqual([big.id, slide.id].sort());
  });
});
