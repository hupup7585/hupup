import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments audit (Dec 1, 2026), refund anytime: a cash or check refund whose save fails part way never stays "sending"
 * (that row counted as a refund on its way and blocked every later refund of the order). It is marked failed, staff
 * see "could not be saved", and a second try goes through. Fails before, passes after.
 */
const h = vi.hoisted(() => ({ failNext: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/refunds", async (orig) => {
  const real = await orig<typeof import("@/lib/refunds")>();
  return {
    ...real,
    applyRefund: async (...a: Parameters<typeof real.applyRefund>) => {
      if (h.failNext) {
        h.failNext = false;
        throw new Error("database went away");
      }
      return real.applyRefund(...a);
    },
  };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { refundPayment, refundablePayments } from "@/lib/refund-anytime";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
});

describe("refund anytime: a cash refund that could not be saved", () => {
  it("is marked failed (never left 'sending'), and the next try goes through", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 5000, totalCents: 5000, paidCents: 5000, paymentMethod: "cash" }).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: 5000, rentalCents: 5000, method: "cash", orderId: o.id, source: "auto" });
    const [p] = await refundablePayments(o.id);
    h.failNext = true;
    await expect(refundPayment({ orderId: o.id, key: p.key, cents: 1000, reason: "test", userId: 1 })).rejects.toThrow("could not be saved");
    const rows = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, o.id));
    expect(rows.map((r) => r.status)).toEqual(["failed"]);
    expect((await refundablePayments(o.id))[0].leftCents).toBe(5000);
    await refundPayment({ orderId: o.id, key: p.key, cents: 1000, reason: "test again", userId: 1 });
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.refundedCents).toBe(1000);
  });
});
