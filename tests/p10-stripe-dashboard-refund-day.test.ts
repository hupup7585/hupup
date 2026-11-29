import { describe, expect, it, vi } from "vitest";

/* P10 (09:00 deep check): a refund made in Stripe's dashboard on a payment that covered several days goes on the day that
   can take it, not whichever day the database returns first. In-memory database. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: false }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

process.env.ADMIN_EMAIL = "owner@example.com";
async function twoDays(ch: string) {
  // inserted day 2 first, so "whichever the database returns first" would be the later day
  const [d2] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-04-12", pickupDate: "2027-04-13", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: ch }).returning();
  const [d1] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-04-11", pickupDate: "2027-04-12", subtotalCents: 5000, totalCents: 5000, paidCents: 5000, paymentMethod: "stripe", stripePaymentId: ch, paymentGroupId: d2.id }).returning();
  await db.update(schema.orders).set({ paymentGroupId: d2.id }).where(eq(schema.orders.id, d2.id));
  return { d1: d1.id, d2: d2.id };
}
const refund = (ch: string, id: string, amount: number) => handleStripeEvent({ type: "refund.created", data: { object: { id, amount, status: "succeeded", charge: ch, payment_intent: null } } });
const refunded = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].refundedCents;

describe("Stripe dashboard refund on a multi-day payment (P10)", () => {
  it("$30 goes on the first day by date that has it ($50 day)", async () => {
    const { d1, d2 } = await twoDays("ch_p10a");
    await refund("ch_p10a", "re_p10a", 3000);
    expect([await refunded(d1), await refunded(d2)]).toEqual([3000, 0]);
  });
  it("$80 does not fit the $50 day: it goes on the $100 day", async () => {
    const { d1, d2 } = await twoDays("ch_p10b");
    await refund("ch_p10b", "re_p10b", 8000);
    expect([await refunded(d1), await refunded(d2)]).toEqual([0, 8000]);
    // its sales-tax share and books entry are on that day too
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, d2));
    expect(books.filter((b) => b.kind === "refund").reduce((n, b) => n + b.amountCents, 0)).toBe(8000);
  });
  it("$120 fits no single day: recorded once on the day with the most left, the Owner emailed to check", async () => {
    h.emails.length = 0;
    const { d1, d2 } = await twoDays("ch_p10c");
    await refund("ch_p10c", "re_p10c", 12000);
    expect([await refunded(d1), await refunded(d2)]).toEqual([0, 12000]);
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.stripeRefundId, "re_p10c")))).toHaveLength(1);
    expect(h.emails.some((s) => /please check the days/.test(s))).toBe(true);
  });
  it("a one-day payment is unchanged", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-04-20", pickupDate: "2027-04-21", subtotalCents: 7000, totalCents: 7000, paidCents: 7000, paymentMethod: "stripe", stripePaymentId: "ch_p10d" }).returning();
    await refund("ch_p10d", "re_p10d", 2000);
    expect(await refunded(o.id)).toBe(2000);
  });
});
