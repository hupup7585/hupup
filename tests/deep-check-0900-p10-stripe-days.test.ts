import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 27, 9:00 AM, P10: a refund made in Stripe's dashboard on a phone payment that covered two rental days
   (both days carry the same payment id) went all on whichever day came first from the database: one day showed $300
   refunded against $150 paid, the other none, and the sales tax given back was capped at one day's tax. Now it is spread
   over the days in date order, each up to what it was paid; one day is unchanged; a repeated notice changes nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

const mk = async (pay: string, date: string, cents: number) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: cents, totalCents: cents, paidCents: cents, paymentMethod: "stripe", stripePaymentId: pay }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("deep check 09:00 P10: dashboard refunds on a payment for several days", () => {
  it("a full $300 refund of a two-day $150 + $150 payment: $150 refunded on each day", async () => {
    const d2 = await mk("pi_p10", "2027-08-03", 15000); // inserted first: the database may return it first
    const d1 = await mk("pi_p10", "2027-08-02", 15000);
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_p10", amount: 30000, status: "succeeded", charge: "ch_p10", payment_intent: "pi_p10" } } });
    expect((await get(d1.id)).refundedCents).toBe(15000);
    expect((await get(d2.id)).refundedCents).toBe(15000);
    // the same refund again (Stripe repeats notices): nothing more
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_p10", amount: 30000, status: "succeeded", charge: "ch_p10", payment_intent: "pi_p10" } } });
    expect((await get(d1.id)).refundedCents + (await get(d2.id)).refundedCents).toBe(30000);
  });
  it("a partial $100 refund goes on the first day", async () => {
    const a = await mk("pi_p10b", "2027-08-09", 15000);
    const b = await mk("pi_p10b", "2027-08-10", 15000);
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_p10b", amount: 10000, status: "succeeded", charge: "ch_p10b", payment_intent: "pi_p10b" } } });
    expect([(await get(a.id)).refundedCents, (await get(b.id)).refundedCents]).toEqual([10000, 0]);
  });
  it("one day: as before", async () => {
    const one = await mk("pi_p10c", "2027-08-16", 20000);
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_p10c", amount: 5000, status: "succeeded", charge: "ch_p10c", payment_intent: "pi_p10c" } } });
    expect((await get(one.id)).refundedCents).toBe(5000);
  });
});
