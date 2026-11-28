import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check 09:00 P10 (Nov 28, 2026): a refund made in Stripe's dashboard on a phone payment that covered several days
   (every day carries the same payment id) is shared out over those days, never more on a day than it was paid. */
const h = vi.hoisted(() => ({ emails: [] as { subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleStripeEvent } from "@/lib/stripe-ops";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

let n = 0;
/** Days of one phone payment: $100 each ($92.49 + $7.51 tax), paid together. */
const days = async (count: number, opts: { refunded?: number[] } = {}) => {
  const pay = `ch_p10_${++n}`;
  const out = [];
  for (let i = 0; i < count; i++)
    out.push(
      (
        await db
          .insert(schema.orders)
          .values({ status: "CONFIRMED", channel: "PHONE", eventDate: `2027-08-${String(10 + i).padStart(2, "0")}`, pickupDate: `2027-08-${String(11 + i).padStart(2, "0")}`, subtotalCents: 9249, taxCents: 751, totalCents: 10000, paidCents: 10000, refundedCents: opts.refunded?.[i] ?? 0, paymentMethod: "stripe", stripePaymentId: pay })
          .returning()
      )[0],
    );
  return { pay, ids: out.map((o) => o.id) };
};
const refunded = async (ids: number[]) => (await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).sort((a, b) => a.id - b.id).map((o) => o.refundedCents);
const rows = async (ids: number[]) => (await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.orderId, ids))).sort((a, b) => a.id - b.id);
const books = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((e) => e.kind === "refund");
const created = (pay: string, id: string, amount: number, status = "succeeded") => ({ type: "refund.created", data: { object: { id, amount, status, charge: pay, payment_intent: null } } });

describe("P10: a dashboard refund on a payment for several days", () => {
  it("two days, $60 refunded: $30 on each day, each with its own refund row and Bookkeeping entry", async () => {
    const { pay, ids } = await days(2);
    await handleStripeEvent(created(pay, "re_p10_even", 6000));
    expect(await refunded(ids)).toEqual([3000, 3000]);
    const r = await rows(ids);
    expect(r.map((x) => x.stripeRefundId)).toEqual([`re_p10_even:o${ids[0]}`, `re_p10_even:o${ids[1]}`]);
    for (const id of ids) expect((await books(id)).reduce((t, e) => t + e.amountCents, 0)).toBe(3000);
  });

  it("each day gives back its own sales tax share (never capped at one day)", async () => {
    const { pay, ids } = await days(2);
    await handleStripeEvent(created(pay, "re_p10_tax", 20000));
    expect(await refunded(ids)).toEqual([10000, 10000]);
    for (const id of ids) expect((await books(id)).reduce((t, e) => t + (e.taxCents ?? 0), 0)).toBe(751);
  });

  it("shared in proportion to what each day has left: $20 left on day 1, $100 on day 2, $60 refunded = $10 + $50", async () => {
    const { pay, ids } = await days(2, { refunded: [8000, 0] });
    await handleStripeEvent(created(pay, "re_p10_uneven", 6000));
    expect(await refunded(ids)).toEqual([9000, 5000]);
  });

  it("odd cents: three days, $100.00 refunded = $33.34 + $33.33 + $33.33, the total exact", async () => {
    const { pay, ids } = await days(3);
    await handleStripeEvent(created(pay, "re_p10_cents", 10000));
    expect(await refunded(ids)).toEqual([3334, 3333, 3333]);
  });

  it("no day ever shows more refunded than it was paid", async () => {
    const { pay, ids } = await days(2, { refunded: [10000, 4000] });
    await handleStripeEvent(created(pay, "re_p10_cap", 6000));
    expect(await refunded(ids)).toEqual([10000, 10000]);
  });

  it("the same refund in a repeated notice, and in charge.refunded with its list, is recorded once", async () => {
    const { pay, ids } = await days(2);
    const ev = created(pay, "re_p10_once", 4000);
    await handleStripeEvent(ev);
    await handleStripeEvent(ev);
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: pay, amount_refunded: 4000, refunds: { data: [{ id: "re_p10_once", amount: 4000, status: "succeeded" }] } } } });
    expect(await refunded(ids)).toEqual([2000, 2000]);
    expect(await rows(ids)).toHaveLength(2);
  });

  it("charge.refunded with no refunds list (newer Stripe): the unrecorded part is shared out, and the refund's own notice later adds nothing", async () => {
    const { pay, ids } = await days(2);
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: pay, amount_refunded: 5000 } } });
    expect(await refunded(ids)).toEqual([2500, 2500]);
    await handleStripeEvent(created(pay, "re_p10_late", 5000));
    expect(await refunded(ids)).toEqual([2500, 2500]);
  });

  it("a shared refund that was pending and then failed is taken off every day, corrected in Bookkeeping, one Owner email", async () => {
    const { pay, ids } = await days(2);
    await handleStripeEvent(created(pay, "re_p10_fail", 6000, "pending"));
    expect(await refunded(ids)).toEqual([3000, 3000]);
    h.emails.length = 0;
    const failed = { type: "refund.updated", data: { object: { id: "re_p10_fail", amount: 6000, status: "failed", failure_reason: "lost_or_stolen_card", charge: pay, payment_intent: null } } };
    await handleStripeEvent(failed);
    await handleStripeEvent(failed);
    expect(await refunded(ids)).toEqual([0, 0]);
    expect((await rows(ids)).every((r) => r.status === "failed")).toBe(true);
    for (const id of ids) expect((await books(id)).reduce((t, e) => t + e.amountCents, 0)).toBe(0);
    const mails = h.emails.filter((e) => /Refund failed on order/.test(e.subject));
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain("$60.00");
    expect(mails[0].text).toContain("shared over 2 days");
  });

  it("a payment for one day is recorded as before (one row with the refund's own id)", async () => {
    const { pay, ids } = await days(1);
    await handleStripeEvent(created(pay, "re_p10_single", 2500));
    expect(await refunded(ids)).toEqual([2500]);
    expect((await rows(ids)).map((r) => r.stripeRefundId)).toEqual(["re_p10_single"]);
  });

  it("a refund for a payment we don't know changes nothing", async () => {
    await handleStripeEvent(created("ch_p10_unknown", "re_p10_none", 1000));
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.stripeRefundId, "re_p10_none")))).toHaveLength(0);
  });
});
