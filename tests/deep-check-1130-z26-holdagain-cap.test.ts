import { describe, expect, it, vi, beforeAll } from "vitest";

/* Deep check Nov 30 03:00, Z26: "Check availability again" on the payment link held the items again for the full link
 * hold even inside the one hour after Shabbes, so the hold ran past {end} (the other timer steps were capped by Y2). */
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
import { holdAgain } from "@/lib/late-payment";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

const after0 = () => "";
describe("Z26: Check availability again inside the hour after Shabbes", () => {
  it("the items are held again only until {end}, never past it", async () => {
    const candles = erevCandleLighting("2027-01-15")!;
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 2, active: true }).returning();
    const refusedAt = min(candles, -5);
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "ADMIN", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: min(refusedAt, 8) } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    const closed = (await paymentsClosed(refusedAt))!;
    await holdRefusedLinkForShabbes([o.id], closed.until!, refusedAt);
    const end = closed.until!; // {end}: the end of the one hour after Shabbes
    // the hold ran out inside the hour; 5 minutes before {end} (the link hold is 10 minutes) the customer presses "Check availability again"
    await db.update(schema.orders).set({ holdExpiresAt: min(end, -20) }).where(eq(schema.orders.id, o.id));
    const r = await holdAgain([o.id], o.id, min(end, -5));
    console.log("DBG", JSON.stringify(r), after0());
    expect(r.held).toContain(o.id);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    console.log("DBG2", after.status, after.holdExpiresAt, end, min(end,-10));
    expect(after.holdExpiresAt!.getTime(), `hold ${after.holdExpiresAt?.toISOString()} end ${end.toISOString()} now ${min(end, -5).toISOString()} r ${JSON.stringify(r)} status ${after.status}`).toBeLessThanOrEqual(end.getTime());
    expect(after.holdExpiresAt!.getTime()).toBeGreaterThan(min(end, -5).getTime());
  });
});
