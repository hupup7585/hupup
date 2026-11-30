import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B6: a Stripe dashboard refund on a booking of several days is split over the days
   (`re_X` on the first, `re_X:day<id>` on the others). When Stripe later says it failed, every part is undone (the
   order's refunded amount and each Bookkeeping refund entry), not the first day's part only. */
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

describe("deep check 11:58 B6: failed Stripe refund over two days", () => {
  it("$150 refunded over a $100 + $100 booking, then failed: both days back to $0, books net 0", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    const mk = async (d: string) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: d, pickupDate: d, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "pi_b6" }).returning())[0];
    const a = await mk("2027-08-01");
    const b = await mk("2027-08-02");
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_b6", amount: 15000, status: "pending", charge: "ch_b6", payment_intent: "pi_b6" } } });
    const refunded = async () => (await db.select().from(schema.orders).where(eq(schema.orders.stripePaymentId, "pi_b6"))).reduce((n, o) => n + o.refundedCents, 0);
    expect(await refunded()).toBe(15000);
    const failed = { type: "refund.updated", data: { object: { id: "re_b6", amount: 15000, status: "failed", failure_reason: "lost_or_stolen_card", charge: "ch_b6", payment_intent: "pi_b6" } } };
    await handleStripeEvent(failed);
    await handleStripeEvent(failed); // once only
    expect(await refunded()).toBe(0);
    for (const o of [a, b]) {
      const books = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id))).filter((e) => e.kind === "refund");
      expect(books.reduce((s, e) => s + e.amountCents, 0)).toBe(0);
    }
    const rows = await db.select().from(schema.orderRefunds);
    expect(rows.every((r) => r.status === "failed")).toBe(true);
  });
});
