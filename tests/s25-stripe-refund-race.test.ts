import { describe, expect, it, vi } from "vitest";

/* Deep check 17:56 S25: Stripe's refund notice arriving before a refund sent from Admin saved its id. The notice finishes
   Admin's own waiting row (no second row, no row left "sending" for 24 hours, counted once). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { refundOrder, refundsFor } from "@/lib/refunds";
import { handleStripeEvent } from "@/lib/stripe-ops";

process.env.STRIPE_REFUNDS_KEY = "rk_test_sandbox"; // the Stripe sandbox key: refunds allowed without the live switch

async function paidStripeOrder(ch: string) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: ch })
    .returning();
  return o.id;
}
/** Stripe's answer to the refund request; meanwhile (before Admin saves anything) Stripe's own notice arrives. */
const stripeWithEarlyNotice = (ch: string, refundId: string, amount: number) =>
  (async () => {
    await handleStripeEvent({ type: "refund.created", data: { object: { id: refundId, amount, status: "succeeded", charge: ch, payment_intent: null } } });
    return new Response(JSON.stringify({ id: refundId, status: "succeeded" }));
  }) as unknown as typeof fetch;

describe("Stripe refund notice before Admin saved the refund (S25)", () => {
  it("one row, finished as Admin's (staff member kept), counted once; nothing left sending", async () => {
    const id = await paidStripeOrder("ch_s25a");
    await refundOrder(id, 4000, 7, stripeWithEarlyNotice("ch_s25a", "re_s25a", 4000));
    const rows = await refundsFor(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stripeRefundId: "re_s25a", status: "succeeded", source: "admin", userId: 7, amountCents: 4000 });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.refundedCents).toBe(4000);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(books.filter((b) => b.kind === "refund").reduce((n, b) => n + b.amountCents, 0)).toBe(4000);
    // the rest can be refunded right away (no "sending" row holding it)
    await refundOrder(id, "full", 7, (async () => new Response(JSON.stringify({ id: "re_s25b", status: "succeeded" }))) as unknown as typeof fetch);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(after.refundedCents).toBe(10000);
  });
  it("a refund made in Stripe's own dashboard (no Admin row waiting) is still recorded as before", async () => {
    const id = await paidStripeOrder("ch_s25c");
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_s25c", amount: 2500, status: "succeeded", charge: "ch_s25c", payment_intent: null } } });
    const rows = await refundsFor(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "stripe_dashboard", userId: null, amountCents: 2500 });
  });
  it("U30: a payment for two rental days, refunded from Admin on the second day: the notice finishes that day's own row (not a second refund on the first day)", async () => {
    const values = (eventDate: string, pickupDate: string) => ({ status: "CONFIRMED" as const, channel: "PHONE" as const, eventDate, pickupDate, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "ch_u30" });
    const [day1] = await db.insert(schema.orders).values(values("2027-02-14", "2027-02-15")).returning();
    const [day2] = await db.insert(schema.orders).values(values("2027-02-15", "2027-02-16")).returning();
    await refundOrder(day2.id, 3000, 7, stripeWithEarlyNotice("ch_u30", "re_u30", 3000));
    expect(await refundsFor(day1.id)).toHaveLength(0);
    const rows = await refundsFor(day2.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stripeRefundId: "re_u30", status: "succeeded", source: "admin", userId: 7, amountCents: 3000 });
    const [d1] = await db.select().from(schema.orders).where(eq(schema.orders.id, day1.id));
    const [d2] = await db.select().from(schema.orders).where(eq(schema.orders.id, day2.id));
    expect([d1.refundedCents, d2.refundedCents]).toEqual([0, 3000]); // counted once, on the day it was sent from
    const books = await db.select().from(schema.bookEntries);
    expect(books.filter((b) => b.kind === "refund" && (b.orderId === day1.id || b.orderId === day2.id)).reduce((n, b) => n + b.amountCents, 0)).toBe(3000);
  });
  it("V12: the charge.refunded notice arrives first (then the refund's own notice): Admin's day-2 refund is one row on day 2, nothing left sending, nothing on day 1", async () => {
    const values = (eventDate: string, pickupDate: string) => ({ status: "CONFIRMED" as const, channel: "PHONE" as const, eventDate, pickupDate, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "ch_v12" });
    const [day1] = await db.insert(schema.orders).values(values("2027-03-14", "2027-03-15")).returning();
    const [day2] = await db.insert(schema.orders).values(values("2027-03-15", "2027-03-16")).returning();
    const stripe = (async () => {
      await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_v12", payment_intent: null, amount_refunded: 2500, refunds: { data: [{ id: "re_v12", amount: 2500, status: "succeeded" }] } } } });
      await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_v12", amount: 2500, status: "succeeded", charge: "ch_v12", payment_intent: null } } });
      return new Response(JSON.stringify({ id: "re_v12", status: "succeeded" }));
    }) as unknown as typeof fetch;
    await refundOrder(day2.id, 2500, 7, stripe);
    expect(await refundsFor(day1.id)).toHaveLength(0);
    const rows = await refundsFor(day2.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stripeRefundId: "re_v12", status: "succeeded", source: "admin", userId: 7, amountCents: 2500 });
    const [d1] = await db.select().from(schema.orders).where(eq(schema.orders.id, day1.id));
    const [d2] = await db.select().from(schema.orders).where(eq(schema.orders.id, day2.id));
    expect([d1.refundedCents, d2.refundedCents]).toEqual([0, 2500]);
    const books = await db.select().from(schema.bookEntries);
    expect(books.filter((b) => b.kind === "refund" && (b.orderId === day1.id || b.orderId === day2.id)).reduce((n, b) => n + b.amountCents, 0)).toBe(2500);
  });
  it("V12: a refund made in Stripe's dashboard on a two-day payment (charge.refunded, no Admin row): spread over the days as before", async () => {
    const values = (eventDate: string, pickupDate: string) => ({ status: "CONFIRMED" as const, channel: "PHONE" as const, eventDate, pickupDate, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "ch_v12b" });
    const [day1] = await db.insert(schema.orders).values(values("2027-03-21", "2027-03-22")).returning();
    const [day2] = await db.insert(schema.orders).values(values("2027-03-22", "2027-03-23")).returning();
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_v12b", payment_intent: null, amount_refunded: 15000, refunds: { data: [{ id: "re_v12b", amount: 15000, status: "succeeded" }] } } } });
    const [d1] = await db.select().from(schema.orders).where(eq(schema.orders.id, day1.id));
    const [d2] = await db.select().from(schema.orders).where(eq(schema.orders.id, day2.id));
    expect([d1.refundedCents, d2.refundedCents]).toEqual([10000, 5000]);
    expect((await refundsFor(day1.id))[0]).toMatchObject({ source: "stripe_dashboard" });
  });
});
