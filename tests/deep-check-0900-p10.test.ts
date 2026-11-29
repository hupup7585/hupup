import { describe, expect, it, vi } from "vitest";

/* Deep check 0900 P10: a Stripe dashboard refund on a payment that covered several days is split across those days
   (each up to what was paid on it), recorded once, with each day's tax share. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

describe("P10: Stripe dashboard refund on a multi-day payment", () => {
  it("split by date across the days, each up to what was paid on it; a repeat notice adds nothing", async () => {
    const day = (eventDate: string, paid: number, tax: number) =>
      db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: paid - tax, totalCents: paid, taxCents: tax, paidCents: paid, stripePaymentId: "pi_multi" } as never).returning();
    const [[a], [b]] = [await day("2027-03-02", 10000, 800), await day("2027-03-01", 6000, 480)];
    const ev = { type: "refund.created", data: { object: { id: "re_multi", amount: 9000, status: "succeeded", charge: null, payment_intent: "pi_multi" } } };
    await handleStripeEvent(ev);
    await handleStripeEvent(ev);
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_multi", payment_intent: "pi_multi", refunds: { data: [{ id: "re_multi", amount: 9000, status: "succeeded" }] } } } });
    const rows = await db.select().from(schema.orders).where(inArray(schema.orders.id, [a.id, b.id]));
    const byId = new Map(rows.map((r) => [r.id, r.refundedCents]));
    expect(byId.get(b.id)).toBe(6000); // the earlier day first, up to what was paid on it
    expect(byId.get(a.id)).toBe(3000); // the rest on the next day
    const refunds = await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.orderId, [a.id, b.id]));
    expect(refunds.map((r) => r.stripeRefundId).sort()).toEqual([`re_multi:${a.id}`, `re_multi:${b.id}`]);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.kind, "refund"));
    expect(books.find((x) => x.orderId === b.id)?.taxCents).toBe(480); // all of the first day's tax
  });
});
