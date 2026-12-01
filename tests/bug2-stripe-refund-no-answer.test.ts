import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Bug 2 (Dec 1, 2026, Hark for Abraham): a Stripe refund that got no answer (network error) may have gone through. A
 * second part refund could still be sent, and the customer refunded twice. Now the earlier try is settled from Stripe's
 * own list first, and Stripe's later notice completes that same row. Fails before, passes after.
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { refundOrder } from "@/lib/refunds";
import { handleStripeEvent } from "@/lib/stripe-ops";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.STRIPE_REFUNDS_KEY = "rk_test_bug2";
});
async function paid(ch: string) {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-29", pickupDate: "2026-12-30", subtotalCents: 20000, totalCents: 20000, paidCents: 20000, paymentMethod: "stripe", stripePaymentId: ch }).returning();
  return o;
}
const rows = async (id: number) => db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, id)).orderBy(schema.orderRefunds.id);
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const down = (async () => {
  throw new TypeError("fetch failed");
}) as unknown as typeof fetch;
/** Stripe: the list of refunds on the payment (GET) and a new refund (POST). */
function stripe(list: Record<string, unknown>[]) {
  const posts: string[] = [];
  const f = (async (url: string, init: RequestInit) => {
    if (init.method === "GET") return new Response(JSON.stringify({ data: list }));
    posts.push(String(init.body));
    return new Response(JSON.stringify({ id: `re_new_${Math.random().toString(36).slice(2)}`, status: "succeeded" }));
  }) as unknown as typeof fetch;
  return { f, posts };
}
const age = async (id: number, minutes: number) => db.update(schema.orderRefunds).set({ createdAt: new Date(Date.now() - minutes * 60_000) }).where(eq(schema.orderRefunds.orderId, id));

describe("bug 2: a Stripe refund with no answer is never sent a second time", () => {
  it("Stripe made the first refund: it is recorded on its own row and the second part refund is not sent", async () => {
    const o = await paid("ch_bug2_a");
    await expect(refundOrder(o.id, 5000, 3, down)).rejects.toThrow("No answer from Stripe");
    const [first] = await rows(o.id);
    expect(first.status).toBe("unknown");
    const s = stripe([{ id: "re_first", amount: 5000, status: "succeeded", created: Math.floor(Date.now() / 1000), metadata: { order_number: String(1000 + o.id), refund_try: String(first.id) } }]);
    // the staff member tries the same 5000 again: Stripe already shows it, so it is recorded, and the rest is what's left
    await refundOrder(o.id, 5000, 3, s.f);
    const after = await rows(o.id);
    expect(after.map((r) => [r.status, r.stripeRefundId, r.amountCents])).toEqual([
      ["succeeded", "re_first", 5000],
      ["succeeded", expect.stringMatching(/^re_new_/), 5000],
    ]);
    expect((await order(o.id)).refundedCents).toBe(10000); // the money really refunded, counted once each
    expect(s.posts[0]).toContain("refund_try");
  });

  it("Stripe cannot be checked: nothing is sent", async () => {
    const o = await paid("ch_bug2_b");
    await expect(refundOrder(o.id, 5000, 3, down)).rejects.toThrow("No answer from Stripe");
    await age(o.id, 5);
    await expect(refundOrder(o.id, 5000, 3, down)).rejects.toThrow(/could not be checked now/);
    expect((await rows(o.id)).map((r) => r.status)).toEqual(["unknown"]);
  });

  it("Stripe shows no refund for the try (after 2 minutes): it is marked failed and the new refund goes", async () => {
    const o = await paid("ch_bug2_c");
    await expect(refundOrder(o.id, 5000, 3, down)).rejects.toThrow("No answer from Stripe");
    const s = stripe([]);
    await expect(refundOrder(o.id, 5000, 3, s.f)).rejects.toThrow(/still waiting for Stripe/); // too soon to say
    expect(s.posts).toEqual([]);
    await age(o.id, 5);
    await refundOrder(o.id, 5000, 3, s.f);
    expect((await rows(o.id)).map((r) => r.status)).toEqual(["failed", "succeeded"]);
    expect((await order(o.id)).refundedCents).toBe(5000);
  });

  it("Stripe's own notice for the unanswered try completes that row (one refund, not two)", async () => {
    const o = await paid("ch_bug2_d");
    await expect(refundOrder(o.id, 5000, 3, down)).rejects.toThrow("No answer from Stripe");
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_note", amount: 5000, status: "succeeded", charge: "ch_bug2_d", payment_intent: null } } });
    expect((await rows(o.id)).map((r) => [r.status, r.stripeRefundId])).toEqual([["succeeded", "re_note"]]);
    expect((await order(o.id)).refundedCents).toBe(5000);
  });
});
