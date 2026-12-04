import { beforeAll, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

/* Stripe refunds, fees, disputes (Abraham, Nov 12, 2026). In-memory database; Stripe is simulated. */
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
import { disputeEvidence, disputesFor, handleStripeEvent, refundOrder, refundStatus, refundsFor, sendDisputeEvidence, syncStripeBalance } from "@/lib/stripe-ops";
import { formEncode, stripeMode, verifyStripeSignature } from "@/lib/stripe";
import { phonePayStatus } from "@/lib/phone-pay";
import { phoneReceipt, sendPhoneReceipt, RECEIPT_APPROVED } from "@/lib/phone-receipt";
import { POST as webhook } from "@/app/api/stripe/webhook/route";

let orderId = 0;
const order = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0];
const calls: { url: string; body: string; key: string; idem?: string }[] = [];
const fakeStripe = (reply: (url: string) => unknown, status = 200) =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body ?? ""), key: String((init.headers as Record<string, string>).Authorization), idem: (init.headers as Record<string, string>)["Idempotency-Key"] });
    return new Response(JSON.stringify(reply(url)), { status });
  }) as unknown as typeof fetch;

beforeAll(async () => {
  process.env.ADMIN_EMAIL = "hupupattractions@gmail.com";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.STRIPE_READ_KEY = "rk_test_read";
  process.env.STRIPE_REFUNDS_KEY = "rk_test_refunds";
  process.env.STRIPE_DISPUTES_KEY = "rk_test_disputes";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18455550144", email: "caller@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryFeeCents: 1500, taxCents: 1747, totalCents: 23247, paidCents: 23247, paymentMethod: "stripe", stripePaymentId: "ch_test_1", paymentResult: "approved", paymentResultAt: new Date(), cardLast4: "4242" })
    .returning();
  orderId = o.id;
});

describe("status in Admin", () => {
  it("Off / Owner test / Live and Stripe test or live mode, from the key", () => {
    expect(phonePayStatus({ STRIPE_READ_KEY: "rk_test_x" }, "owner_test")).toMatchObject({ mode: "Owner test", configured: false, stripe: "Stripe test mode" });
    expect(phonePayStatus({ STRIPE_READ_KEY: "rk_live_x" }, "live").stripe).toBe("Stripe live mode");
    expect(phonePayStatus({}, "off")).toMatchObject({ mode: "Off", stripe: "Stripe keys not in Vercel yet" });
    expect(stripeMode({ STRIPE_REFUNDS_KEY: "rk_test_1" })).toBe("test");
  });
});

describe("refunds from Admin", () => {
  it("part, then the rest: Partly refunded, then Refunded; recorded with who and when; read key never used for refunds", async () => {
    const f = fakeStripe(() => ({ id: "re_1", status: "succeeded" }));
    const r1 = await refundOrder(orderId, 5000, 7, f);
    expect(r1.amountCents).toBe(5000);
    expect(calls.at(-1)!.url).toBe("https://api.stripe.com/v1/refunds");
    expect(calls.at(-1)!.body).toContain("charge=ch_test_1");
    expect(calls.at(-1)!.body).toContain("amount=5000");
    expect(calls.at(-1)!.key).toBe("Bearer rk_test_refunds");
    expect(calls.at(-1)!.idem).toMatch(/^refund-/);
    expect(refundStatus(await order())).toBe("Partly refunded");
    await expect(refundOrder(orderId, 99999, 7, f)).rejects.toThrow("At most $182.47");
    await refundOrder(orderId, "full", 7, fakeStripe(() => ({ id: "re_2", status: "succeeded" })));
    expect(refundStatus(await order())).toBe("Refunded");
    expect((await order()).refundedCents).toBe(23247);
    const list = await refundsFor(orderId);
    expect(list.map((r) => [r.amountCents, r.userId, r.source])).toEqual([[18247, 7, "admin"], [5000, 7, "admin"]]);
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.kind, "refund"));
    expect(books.map((b) => b.amountCents).sort()).toEqual([18247, 5000].sort());
  });
  it("a failed refund is kept and nothing changes on the order", async () => {
    const before = (await order()).refundedCents;
    await db.update(schema.orders).set({ refundedCents: 0 }).where(eq(schema.orders.id, orderId));
    h.emails.length = 0;
    await expect(refundOrder(orderId, 100, 7, fakeStripe(() => ({ error: { message: "Card closed" } }), 402))).rejects.toThrow("The card company didn't accept the refund (Card closed).");
    expect((await refundsFor(orderId))[0]).toMatchObject({ status: "failed", error: "The card company didn't accept the refund (Card closed)." });
    expect(h.emails.find((e) => e.subject.startsWith("Refund failed on order"))?.to).toBe("hupupattractions@gmail.com");
    await db.update(schema.orders).set({ refundedCents: before }).where(eq(schema.orders.id, orderId));
  });
  it("cash orders can't be refunded here", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 100, paidCents: 100, paymentMethod: "cash" }).returning();
    await expect(refundOrder(o.id, "full", 7, fakeStripe(() => ({})))).rejects.toThrow("no card payment to refund");
  });
});

describe("Stripe fees and payouts (read-only key)", () => {
  it("pulls balance lines and payouts; each fee goes in the books once", async () => {
    const f = fakeStripe((url) =>
      url.includes("/v1/payouts")
        ? { data: [{ id: "po_1", amount: 22540, status: "paid", arrival_date: 1794600000, created: 1794500000 }] }
        : { has_more: false, data: [{ id: "txn_1", type: "charge", amount: 23247, fee: 704, net: 22543, description: "order", source: "ch_test_1", created: 1794500000, available_on: 1794600000 }] },
    );
    expect(await syncStripeBalance(f)).toEqual({ added: 1, payouts: 1 });
    expect(calls.at(-1)!.key).toBe("Bearer rk_test_read");
    await syncStripeBalance(f);
    const fees = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.kind, "processor_fee"));
    expect(fees.map((x) => [x.amountCents, x.category, x.orderId])).toEqual([[704, "Stripe fees", orderId]]);
    const [line] = await db.select().from(schema.stripeBalanceLines);
    expect(line.orderId).toBe(orderId);
  });
});

describe("disputes", () => {
  const sign = (body: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex")}`;
  it("Stripe's signature is checked", async () => {
    const body = JSON.stringify({ type: "charge.dispute.created", data: { object: {} } });
    expect(verifyStripeSignature(body, sign(body), "whsec_test")).toBe(true);
    expect(verifyStripeSignature(body, sign(body, 1000), "whsec_test")).toBe(false); // too old
    expect((await webhook(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": "t=1,v1=bad" } }))).status).toBe(400);
  });
  it("a dispute shows on the order and emails Abraham; Send proof sends the order, phone read-back and delivery record", async () => {
    const body = JSON.stringify({ type: "charge.dispute.created", data: { object: { id: "dp_1", amount: 23247, reason: "fraudulent", status: "needs_response", charge: "ch_test_1", evidence_details: { due_by: 1795000000 } } } });
    const res = await webhook(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": sign(body) } }));
    expect(res.status).toBe(200);
    const [d] = await disputesFor(orderId);
    expect(d).toMatchObject({ stripeDisputeId: "dp_1", amountCents: 23247, status: "needs_response" });
    const mail = h.emails.find((e) => e.subject.startsWith("Dispute on order"));
    expect(mail?.to).toBe("hupupattractions@gmail.com");
    const ev = await disputeEvidence(orderId);
    expect(ev.uncategorized_text).toContain("Your total is 232 dollars and 47 cents");
    expect(ev.uncategorized_text).toContain("card ending 4242");
    expect(ev.uncategorized_text).toContain("Delivery Photos");
    const f = fakeStripe(() => ({ id: "dp_1" }));
    await sendDisputeEvidence(d.id, 7, f);
    expect(calls.at(-1)!.key).toBe("Bearer rk_test_disputes");
    expect(calls.at(-1)!.url).toBe("https://api.stripe.com/v1/disputes/dp_1");
    expect(decodeURIComponent(calls.at(-1)!.body)).toContain("evidence[uncategorized_text]=");
    expect(calls.at(-1)!.body).toContain("submit=true");
    await expect(sendDisputeEvidence(d.id, 7, f)).rejects.toThrow("already sent");
  });
  it("refunds made in Stripe's dashboard show on the order too", async () => {
    await db.update(schema.orders).set({ refundedCents: 0 }).where(eq(schema.orders.id, orderId));
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_test_1", refunds: { data: [{ id: "re_dash", amount: 1000, status: "succeeded" }] } } } });
    expect((await order()).refundedCents).toBe(1000);
    expect((await refundsFor(orderId))[0].source).toBe("stripe_dashboard");
  });
  it("deep check 16: newer Stripe events with no refunds list: only the part not recorded yet is added, once", async () => {
    const recorded = (await refundsFor(orderId)).filter((r) => r.status !== "failed").reduce((s, r) => s + r.amountCents, 0);
    const before = (await order()).refundedCents;
    const ev = { type: "charge.refunded", data: { object: { id: "ch_test_1", amount_refunded: recorded + 700 } } };
    await handleStripeEvent(ev);
    await handleStripeEvent(ev);
    expect((await order()).refundedCents).toBe(before + 700);
    // nothing new at Stripe: nothing added
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_test_1", amount_refunded: recorded + 700 } } });
    expect((await order()).refundedCents).toBe(before + 700);
    // the same refund's own notice arriving after the fallback recorded it: not counted again
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_late", amount: 700, status: "succeeded", charge: "ch_test_1", payment_intent: null } } });
    expect((await order()).refundedCents).toBe(before + 700);
  });
  it("deep check 06:00 M11: a booking of two days paid together: a refund recorded on day 2 is not added again on day 1", async () => {
    const mk = async (d: string) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: d, pickupDate: d, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, stripePaymentId: "pi_m11" }).returning())[0];
    const a = await mk("2027-05-02");
    const b = await mk("2027-05-03");
    const { applyRefund } = await import("@/lib/refunds");
    await applyRefund(b, { amountCents: 4000, refundId: "re_m11_admin", provider: "stripe", source: "admin", userId: null });
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_m11", payment_intent: "pi_m11", amount_refunded: 4000 } } });
    const both = (await db.select().from(schema.orders).where(eq(schema.orders.stripePaymentId, "pi_m11"))).reduce((n, o) => n + o.refundedCents, 0);
    expect(both).toBe(4000);
    expect(a.id).toBeGreaterThan(0);
  });
  it("nested params are encoded the way Stripe expects", () => {
    expect(formEncode({ evidence: { customer_name: "A B" }, submit: true })).toEqual(["evidence%5Bcustomer_name%5D=A%20B", "submit=true"]);
  });
});

describe("our receipt (approved; replaces the short payment email)", () => {
  it("order number, date and time with year, amount, last 4; sent from info@", async () => {
    const r = phoneReceipt({ orderId: 5, paidAt: new Date("2026-11-12T20:05:00Z"), amountCents: 23247, last4: "4242", name: "Sara Klein" });
    expect(r.subject).toBe("Hup Up Attractions receipt for order #1005");
    expect(r.text).toContain("Paid on: Nov 12, 2026, 3:05 PM");
    expect(r.text).toContain("Amount: $232.47");
    expect(r.text).toContain("Card: ending in 4242");
    expect(RECEIPT_APPROVED).toBe(true); // approved Nov 13, 2026
    h.emails.length = 0;
    expect((await sendPhoneReceipt("caller@example.com", { orderId: 5, paidAt: new Date(), amountCents: 1, last4: null }, false)).sent).toBe(false); // switch off: nothing sent
    expect(h.emails).toHaveLength(0);
    expect((await sendPhoneReceipt("caller@example.com", { orderId: 5, paidAt: new Date(), amountCents: 1, last4: "4242" })).sent).toBe(true);
    expect(h.emails[0].subject).toBe("Hup Up Attractions receipt for order #1005");
  });
});

describe("deep check 0600 M11 + M12 (Stripe refund notices)", () => {
  const mk = async (pay: string, date: string) =>
    (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: pay }).returning())[0];
  it("M11: a payment for several days: a refund already recorded on another day is not recorded again", async () => {
    const a = await mk("ch_multi", "2027-06-01");
    const b = await mk("ch_multi", "2027-06-02");
    await db.insert(schema.orderRefunds).values({ orderId: b.id, amountCents: 500, stripeRefundId: "re_on_day_two", status: "succeeded", source: "admin", provider: "stripe" });
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_multi", amount_refunded: 500 } } });
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, a.id)))).toHaveLength(0);
  });
  it("M12: the two kinds of notice for one refund arriving together record it once", async () => {
    const c = await mk("ch_pair", "2027-06-05");
    await Promise.all([
      handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_pair", amount_refunded: 300 } } }),
      handleStripeEvent({ type: "refund.created", data: { object: { id: "re_pair", amount: 300, status: "succeeded", charge: "ch_pair", payment_intent: null } } }),
    ]);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, c.id));
    expect(after.refundedCents).toBe(300);
    expect((await db.select().from(schema.appSettings)).filter((s) => s.key.startsWith("lock:"))).toHaveLength(0);
  });
});

describe("deep check Nov 28 S25: Stripe's refund notice arrives before Admin saved Stripe's answer", () => {
  it("one refund row, by the staff member, counted once; never left 'sending', no 'not fully saved' email", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-20", pickupDate: "2027-06-21", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: "ch_race" }).returning();
    const before = h.emails.length;
    const f = (async (url: string) => {
      // the notice comes in while Admin is still waiting for Stripe's answer
      await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_race", amount: 2500, status: "succeeded", charge: "ch_race", payment_intent: null } } });
      return new Response(JSON.stringify(url.endsWith("/v1/refunds") ? { id: "re_race", status: "succeeded" } : {}), { status: 200 });
    }) as unknown as typeof fetch;
    const row = await refundOrder(o.id, 2500, 7, f);
    const rows = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, o.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stripeRefundId: "re_race", status: "succeeded", source: "admin", userId: 7, amountCents: 2500 });
    expect(row.id).toBe(rows[0].id);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.refundedCents).toBe(2500);
    expect(h.emails.slice(before).some((e) => /not fully saved/.test(e.subject))).toBe(false);
  });
});

describe("deep check 0600 M12 second half: a pending Stripe refund that later fails", () => {
  const mk = async (pay: string, date: string) =>
    (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: pay }).returning())[0];
  const refundsOn = async (orderId: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId))).filter((e) => e.kind === "refund");
  it("is taken off the order, corrected in Bookkeeping, marked failed and the Owner emailed; once only", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    const o = await mk("ch_fail", "2027-07-01");
    await handleStripeEvent({ type: "refund.created", data: { object: { id: "re_fail", amount: 2500, status: "pending", charge: "ch_fail", payment_intent: null } } });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].refundedCents).toBe(2500);
    h.emails.length = 0;
    const failed = { type: "refund.updated", data: { object: { id: "re_fail", amount: 2500, status: "failed", failure_reason: "expired_or_canceled_card", charge: "ch_fail", payment_intent: null } } };
    await handleStripeEvent(failed);
    await handleStripeEvent(failed); // a repeated notice changes nothing more
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].refundedCents).toBe(0);
    const [row] = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.stripeRefundId, "re_fail"));
    expect(row.status).toBe("failed");
    expect(row.error).toMatch(/expired_or_canceled_card/);
    const books = await refundsOn(o.id);
    expect(books.reduce((s, e) => s + e.amountCents, 0)).toBe(0); // the refund and its correction
    expect(books).toHaveLength(2);
    expect(h.emails.filter((e) => /Refund failed on order/.test(e.subject))).toHaveLength(1);
  });
  it("an Admin refund that later fails is reversed the same way", async () => {
    const o = await mk("ch_fail2", "2027-07-02");
    const { applyRefund } = await import("@/lib/refunds");
    await applyRefund(o, { amountCents: 1000, refundId: "re_admin_fail", provider: "stripe", source: "admin", userId: 1, status: "pending" });
    await handleStripeEvent({ type: "charge.refund.updated", data: { object: { id: "re_admin_fail", amount: 1000, status: "canceled", charge: "ch_fail2", payment_intent: null } } });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].refundedCents).toBe(0);
  });
  it("recorded only by the charge total: the Owner is emailed to check (nothing guessed)", async () => {
    const o = await mk("ch_fail3", "2027-07-03");
    await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_fail3", amount_refunded: 700 } } });
    h.emails.length = 0;
    await handleStripeEvent({ type: "refund.updated", data: { object: { id: "re_unknown", amount: 700, status: "failed", charge: "ch_fail3", payment_intent: null } } });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].refundedCents).toBe(700);
    expect(h.emails.some((e) => /A Stripe refund failed on order/.test(e.subject))).toBe(true);
  });
});

describe("re-check Nov 28 (M32): no clear answer from Stripe is 'unknown', never 'failed'", () => {
  const mk = async (pay: string) =>
    (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-08-01", pickupDate: "2027-08-01", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "stripe", stripePaymentId: pay }).returning())[0];
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("a Stripe server error or no answer: kept as unknown and counted (a retry can't refund twice); a clear refusal is failed", async () => {
    const a = await mk("ch_5xx");
    await expect(refundOrder(a.id, 3000, 7, answer(502, { error: { message: "Bad gateway" } }))).rejects.toThrow(/may have gone through: check Stripe/);
    const rows = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, a.id));
    expect(rows.map((r) => r.status)).toEqual(["unknown"]);
    // bug 2 (Dec 1, 2026): the unanswered try is first settled from Stripe's list (here: Stripe did make it), so "full"
    // is only the rest and the first refund is recorded once
    const listed = (async (_u: string, init: RequestInit) =>
      new Response(JSON.stringify(init.method === "GET" ? { data: [{ id: "re_5xx", amount: 3000, status: "succeeded", created: Math.floor(Date.now() / 1000), metadata: { refund_try: String(rows[0].id) } }] } : { id: "re_x", status: "succeeded" }))) as unknown as typeof fetch;
    await expect(refundOrder(a.id, "full", 7, listed)).resolves.toMatchObject({ amountCents: 7000 }); // only the rest
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, a.id))).map((r) => [r.status, r.stripeRefundId])).toEqual([["succeeded", "re_5xx"], ["succeeded", "re_x"]]);
    const b = await mk("ch_net");
    const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    await expect(refundOrder(b.id, 1000, 7, down)).rejects.toThrow(/may have gone through/);
    const c = await mk("ch_4xx");
    await expect(refundOrder(c.id, 1000, 7, answer(400, { error: { message: "Charge ch_4xx has already been refunded.", code: "charge_already_refunded" } }))).rejects.toThrow(/already refunded/);
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, c.id))).map((r) => r.status)).toEqual(["failed"]);
  });
});
