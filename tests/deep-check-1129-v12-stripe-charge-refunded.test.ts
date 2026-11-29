import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 14:58 V12 (U30 / S25 NOT FIXED for charge.refunded; Stripe off today): one Stripe payment for two
   rental days; Admin refunds $30 on day 2 and Stripe's charge.refunded notice (with its refunds list) arrives first. It
   spread the refund from day 1 and left Admin's day-2 row "sending" for good. Now it takes over Admin's own row. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent, refundOrder } from "@/lib/stripe-ops";

describe("V12: charge.refunded first, Admin's refund on day 2", () => {
  it("one refund row on day 2, by the staff member, status saved", async () => {
    process.env.ADMIN_EMAIL = "staff@test.invalid";
    process.env.STRIPE_READ_KEY = "rk_test_read";
    process.env.STRIPE_REFUNDS_KEY = "rk_test_refunds";
    const mk = async (date: string) =>
      (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "ch_two" }).returning())[0];
    const d1 = await mk("2027-08-01");
    const d2 = await mk("2027-08-02");
    const f = (async (url: string) => {
      await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_two", payment_intent: null, amount_refunded: 3000, refunds: { data: [{ id: "re_two", amount: 3000, status: "succeeded" }] } } } } as never);
      return new Response(JSON.stringify(url.endsWith("/v1/refunds") ? { id: "re_two", status: "succeeded" } : {}), { status: 200 });
    }) as unknown as typeof fetch;
    await refundOrder(d2.id, 3000, 7, f);
    const rows = await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.orderId, [d1.id, d2.id]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId: d2.id, stripeRefundId: "re_two", status: "succeeded", source: "admin", userId: 7 });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, d1.id)))[0].refundedCents).toBe(0);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, d2.id)))[0].refundedCents).toBe(3000);
  });
});
