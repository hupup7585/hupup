import { describe, expect, it, vi, beforeAll } from "vitest";

/* Deep check Nov 30, 2026 17:58 D4 (Z26 leftover): "Choose this option" on a payment link refused for Shabbos, chosen
   inside the one hour after Shabbos, held the items for the full link hold: past {end}. Now never past {end}. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { db, schema } from "@/lib/db";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { erevCandleLighting } from "@/lib/jewish-calendar";
import { chooseLinkOption, removedWithOptions } from "@/lib/late-payment";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

describe("D4: a pay-link option chosen inside the hour after Shabbos", () => {
  it("is held only until {end}, never past it", async () => {
    const candles = erevCandleLighting("2027-01-15")!;
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
    const [castle] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 5, active: true }).returning();
    const refusedAt = min(candles, -5);
    const [a] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "ADMIN", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 0, deliveryAddress: "5 Forest Rd, Kiryas Joel, NY 10950", holdExpiresAt: min(refusedAt, 25), linkRemoved: [{ productId: castle.id, qty: 1, eventDate: "2027-03-01", name: "Castle" }] } as never)
      .returning();
    const closed = (await paymentsClosed(refusedAt))!;
    await holdRefusedLinkForShabbes([a.id], closed.until!, refusedAt);
    const end = closed.until!;
    const [r] = await removedWithOptions(a.id);
    const opt = r.options.find((o) => o.productId === castle.id)!;
    expect(opt).toBeTruthy();
    expect(await chooseLinkOption(a.id, r.index, opt.productId, opt.date, min(end, -5))).toBe(true);
    const held = (await db.select().from(schema.orders)).filter((o) => o.status === "PENDING_PAYMENT");
    expect(held.length).toBeGreaterThan(0);
    for (const o of held) expect(o.holdExpiresAt!.getTime(), `order ${o.id} held to ${o.holdExpiresAt!.toISOString()}, end ${end.toISOString()}`).toBeLessThanOrEqual(end.getTime());
  });
});
