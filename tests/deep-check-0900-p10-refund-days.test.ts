import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check 09:00 P10 (Nov 28, 2026): a refund made in Stripe's own dashboard on a phone payment that covered several
 * days (every day carries the same Stripe payment id) used to land whole on whichever day the database returned first,
 * with that one day's tax share. Now it is split over the days, earliest first, each up to what is still paid on it.
 * In-memory database; Stripe's notices are simulated.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

// A day of a phone booking paid by Stripe: $100.00 rentals incl. $8.00 sales tax, paid in full
const day = async (pay: string, date: string) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 9200, taxCents: 800, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: pay }).returning())[0];
const orders = async (...ids: number[]) => (await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).sort((a, b) => a.id - b.id);
const refundRows = async (...ids: number[]) => (await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.orderId, ids))).sort((a, b) => a.id - b.id);
const bookRefunds = async (orderId: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId))).filter((e) => e.kind === "refund");
const refundCreated = (id: string, amount: number, charge: string, status = "succeeded") => ({ type: "refund.created", data: { object: { id, amount, status, charge, payment_intent: null } } });

describe("deep check 09:00 P10: Stripe dashboard refund on a payment for several days", () => {
  it("is split over the days, earliest first, each with its own tax share; a repeated notice adds nothing", async () => {
    const later = await day("ch_p10a", "2027-08-02"); // made first, so the old code could pick it
    const earlier = await day("ch_p10a", "2027-08-01");
    await handleStripeEvent(refundCreated("re_p10a", 15000, "ch_p10a"));
    const [l, e] = [(await orders(later.id))[0], (await orders(earlier.id))[0]];
    expect(e.refundedCents).toBe(10000); // the earliest day first, up to what was paid on it
    expect(l.refundedCents).toBe(5000);
    const rows = await refundRows(earlier.id, later.id);
    expect(rows.map((r) => [r.orderId, r.amountCents, r.stripeRefundId])).toEqual([
      [earlier.id, 10000, "re_p10a"],
      [later.id, 5000, `re_p10a#day${later.id}`],
    ]);
    // each day gives back its own share of tax: all $8.00 on the fully refunded day, half on the other
    expect((await bookRefunds(earlier.id)).reduce((n, x) => n + (x.taxCents ?? 0), 0)).toBe(800);
    expect((await bookRefunds(later.id)).reduce((n, x) => n + (x.taxCents ?? 0), 0)).toBe(400);
    // the same refund again, and the charge notice listing it: nothing more
    await handleStripeEvent(refundCreated("re_p10a", 15000, "ch_p10a"));
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_p10a", amount_refunded: 15000, refunds: { data: [{ id: "re_p10a", amount: 15000, status: "succeeded" }] } } } });
    expect((await orders(earlier.id, later.id)).reduce((n, o) => n + o.refundedCents, 0)).toBe(15000);
    expect(await refundRows(earlier.id, later.id)).toHaveLength(2);
  });

  it("a charge notice without the refunds list (newer Stripe versions) is split the same way, and recorded once", async () => {
    const a = await day("ch_p10b", "2027-08-05");
    const b = await day("ch_p10b", "2027-08-06");
    const n = { type: "charge.refunded", data: { object: { id: "ch_p10b", amount_refunded: 12000 } } };
    await handleStripeEvent(n);
    await handleStripeEvent(n);
    const [oa, ob] = await orders(a.id, b.id);
    expect([oa.refundedCents, ob.refundedCents]).toEqual([10000, 2000]);
    // the refund's own notice after it is not added on top (the charge total already recorded it)
    await handleStripeEvent(refundCreated("re_p10b", 12000, "ch_p10b"));
    expect((await orders(a.id, b.id)).reduce((s, o) => s + o.refundedCents, 0)).toBe(12000);
  });

  it("a split refund that later fails is taken off every day and corrected in Bookkeeping", async () => {
    const a = await day("ch_p10c", "2027-08-10");
    const b = await day("ch_p10c", "2027-08-11");
    await handleStripeEvent(refundCreated("re_p10c", 14000, "ch_p10c", "pending"));
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([10000, 4000]);
    h.emails.length = 0;
    const failed = { type: "refund.updated", data: { object: { id: "re_p10c", amount: 14000, status: "failed", failure_reason: "lost_or_stolen_card", charge: "ch_p10c", payment_intent: null } } };
    await handleStripeEvent(failed);
    await handleStripeEvent(failed); // again: nothing more
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([0, 0]);
    expect((await refundRows(a.id, b.id)).map((r) => r.status)).toEqual(["failed", "failed"]);
    for (const id of [a.id, b.id]) expect((await bookRefunds(id)).reduce((s, x) => s + x.amountCents, 0)).toBe(0); // each refund and its correction
    expect(h.emails.filter((x) => /Refund failed on order/.test(x.subject))).toHaveLength(2); // one per day corrected
  });

  it("an Admin refund already recorded on one day is never recorded again by Stripe's notice", async () => {
    const a = await day("ch_p10d", "2027-08-15");
    const b = await day("ch_p10d", "2027-08-16");
    const { applyRefund } = await import("@/lib/refunds");
    await applyRefund(b, { amountCents: 3000, refundId: "re_p10d_admin", provider: "stripe", source: "admin", userId: 1 });
    await handleStripeEvent(refundCreated("re_p10d_admin", 3000, "ch_p10d"));
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_p10d", amount_refunded: 3000, refunds: { data: [{ id: "re_p10d_admin", amount: 3000, status: "succeeded" }] } } } });
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([0, 3000]);
    expect(await refundRows(a.id, b.id)).toHaveLength(1);
  });

  it("a run cut off after the first day's part: the next notice adds only the missing part", async () => {
    const a = await day("ch_p10e", "2027-08-20");
    const b = await day("ch_p10e", "2027-08-21");
    const { applyRefund } = await import("@/lib/refunds");
    await applyRefund(a, { amountCents: 10000, refundId: "re_p10e", provider: "stripe", source: "stripe_dashboard", userId: null }); // what the cut-off run had saved
    await handleStripeEvent(refundCreated("re_p10e", 16000, "ch_p10e"));
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([10000, 6000]);
    expect((await refundRows(a.id, b.id)).map((r) => r.stripeRefundId)).toEqual(["re_p10e", `re_p10e#day${b.id}`]);
  });

  it("more than was paid on the days: the rest goes on the last day; a payment for one day is recorded exactly as before", async () => {
    const a = await day("ch_p10f", "2027-08-25");
    const b = await day("ch_p10f", "2027-08-26");
    await handleStripeEvent(refundCreated("re_p10f", 20500, "ch_p10f"));
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([10000, 10500]);
    const one = await day("ch_p10g", "2027-08-28");
    await handleStripeEvent(refundCreated("re_p10g", 2500, "ch_p10g"));
    const rows = await refundRows(one.id);
    expect(rows.map((r) => [r.amountCents, r.stripeRefundId])).toEqual([[2500, "re_p10g"]]);
    expect((await bookRefunds(one.id)).reduce((n, x) => n + (x.taxCents ?? 0), 0)).toBe(200);
  });

  it("refund ids with an underscore never match another refund's parts (no LIKE wildcards)", async () => {
    const a = await day("ch_p10h", "2027-09-01");
    const b = await day("ch_p10h", "2027-09-02");
    await handleStripeEvent(refundCreated("reAx1", 15000, "ch_p10h")); // parts "reAx1" and "reAx1#day<b>"
    // "re_x1" is a different refund; as a LIKE pattern its "_" would match the "A" and find reAx1's part
    await handleStripeEvent(refundCreated("re_x1", 3000, "ch_p10h"));
    expect((await orders(a.id, b.id)).map((o) => o.refundedCents)).toEqual([10000, 8000]);
  });
});
