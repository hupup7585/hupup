import crypto, { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Long list item 9 (Dec 2, 2026): every Sola and Stripe webhook is idempotent (the same notice twice never records
 * twice), checks its PIN / signing secret, and counts the amount Sola or Stripe sent (never more, never "paid" for
 * less than the total). Through the real webhook routes; Sola and Stripe are simulated. In-memory database.
 */
const h = vi.hoisted(() => ({ emails: [] as string[], texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string, text?: string) => (h.emails.push(`${subject}\n${text ?? ""}`), { sent: true }),
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { POST as solaWebhook } from "@/app/api/sola/webhook/route";
import { POST as stripeWebhook } from "@/app/api/stripe/webhook/route";

const solaPost = (fields: Record<string, string>, pin = "pin") => {
  const lowered = Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  const sig = crypto.createHash("md5").update(lowered.map(([, v]) => v).join("") + pin).digest("hex");
  return solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(fields).toString(), headers: { "ck-signature": sig, "content-type": "application/x-www-form-urlencoded" } }));
};
const stripeSign = (body: string, secret = "whsec_test", t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
const stripePost = (event: unknown, secret?: string) => {
  const body = JSON.stringify(event);
  return stripeWebhook(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": stripeSign(body, secret) } }));
};
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
let n = 0;
async function waiting(totalCents = 15000) {
  n++;
  const [c] = await db.insert(schema.customers).values({ name: "Chana", phone: `+1845555${String(4000 + n)}` }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "WEB", customerId: c.id, eventDate: day(30 + n), pickupDate: day(31 + n), subtotalCents: totalCents, totalCents, holdExpiresAt: new Date(Date.now() + 10 * 60_000) })
    .returning();
  return o.id;
}
const sale = (id: number, ref: string, amount: string) => ({ xCommand: "cc:sale", xResult: "A", xStatus: "Approved", xRefNum: ref, xAmount: amount, xInvoice: invoiceFor(id), xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: new Date().toLocaleString("en-US", { timeZone: "America/New_York" }) });

beforeAll(() => {
  process.env.SOLA_WEBHOOK_PIN = "pin";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  process.env.STRIPE_READ_KEY = "rk_test_read";
  // Sola's report (the order checks) finds nothing extra
  globalThis.fetch = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [] }))) as unknown as typeof fetch;
});

describe("Sola webhook (long list item 9)", () => {
  it("a wrong PIN or no signature: refused (401), nothing recorded", async () => {
    const id = await waiting();
    expect((await solaPost(sale(id, "I9-BAD", "150.00"), "wrong")).status).toBe(401);
    const noSig = await solaWebhook(new Request("https://hupup.example/api/sola/webhook", { method: "POST", body: new URLSearchParams(sale(id, "I9-BAD", "150.00")).toString() }));
    expect(noSig.status).toBe(401);
    const o = await get(id);
    expect([o.status, o.paidCents, o.solaRefNum]).toEqual(["PENDING_PAYMENT", 0, null]);
  });

  it("no PIN set in Vercel: refused (503), nothing recorded", async () => {
    const id = await waiting();
    delete process.env.SOLA_WEBHOOK_PIN;
    try {
      expect((await solaPost(sale(id, "I9-NOPIN", "150.00"))).status).toBe(503);
    } finally {
      process.env.SOLA_WEBHOOK_PIN = "pin";
    }
    expect((await get(id)).paidCents).toBe(0);
  });

  it("the same approved notice twice (one after the other, and two at the same moment): counted once, one paid text", async () => {
    const id = await waiting();
    h.texts.length = 0;
    expect((await solaPost(sale(id, "I9-A", "150.00"))).status).toBe(200);
    expect((await solaPost(sale(id, "I9-A", "150.00"))).status).toBe(200);
    let o = await get(id);
    expect([o.status, o.paidCents, o.solaRefNum]).toEqual(["CONFIRMED", 15000, "I9-A"]);
    const id2 = await waiting();
    const both = await Promise.all([solaPost(sale(id2, "I9-B", "150.00")), solaPost(sale(id2, "I9-B", "150.00"))]);
    expect(both.every((r) => r.status === 200 || r.status === 503)).toBe(true); // 503 = "in progress, Sola sends it again"
    o = await get(id2);
    expect(o.paidCents).toBe(15000);
    const approved = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "payment.approved"));
    expect(approved.filter((a) => (a.after as { solaRef?: string }).solaRef === "I9-B")).toHaveLength(1);
  });

  it("amount: less than the total is counted as a part payment, never Confirmed; the amount counted is Sola's", async () => {
    const id = await waiting(15000);
    await solaPost(sale(id, "I9-PART", "100.00"));
    const o = await get(id);
    expect(o.paidCents).toBe(10000);
    expect(o.status).not.toBe("CONFIRMED");
  });

  it("Payments deep check item 9: with payLinkAmountCheck on, the Owner's email says the amount was changed on the card page (Off: as before)", async () => {
    const { saveSetting } = await import("@/lib/settings");
    h.emails.length = 0;
    await solaPost(sale(await waiting(15000), "I9-LESS1", "10.00"));
    expect(h.emails.some((s) => /paid less than the total/.test(s))).toBe(true);
    expect(h.emails.some((s) => /changed on Sola's card page/.test(s))).toBe(false);
    await saveSetting("payLinkAmountCheck" as never, true as never);
    try {
      const id = await waiting(15000);
      await solaPost(sale(id, "I9-LESS2", "10.00"));
      expect((await get(id)).status).toBe("NEEDS_ATTENTION");
      expect(h.emails.some((s) => /changed on Sola's card page: the payment link asked for \$150\.00/.test(s))).toBe(true);
    } finally {
      await saveSetting("payLinkAmountCheck" as never, false as never);
    }
  });

  it("amount: a zero or missing amount is never counted", async () => {
    const id = await waiting();
    expect(await (await solaPost(sale(id, "I9-ZERO", "0.00"))).text()).toBe("ignored (zero amount)");
    expect((await get(id)).paidCents).toBe(0);
  });

  it("a refund, void or auth-only notice for the same invoice is never counted as money", async () => {
    const id = await waiting();
    for (const cmd of ["cc:refund", "cc:void", "cc:authonly"]) await solaPost({ ...sale(id, `I9-${cmd}`, "150.00"), xCommand: cmd });
    expect((await get(id)).paidCents).toBe(0);
  });

  it("the same declined notice twice: Card Declined once, the extra minutes added once", async () => {
    const id = await waiting();
    const before = (await get(id)).holdExpiresAt!.getTime();
    const declined = { ...sale(id, "I9-DECL", "150.00"), xResult: "D", xStatus: "Declined", xResponseResult: "Declined" };
    await solaPost(declined);
    const once = (await get(id)).holdExpiresAt!.getTime();
    await solaPost(declined);
    const o = await get(id);
    expect(o.paymentResult).toBe("declined");
    expect(o.paidCents).toBe(0);
    expect(o.holdExpiresAt!.getTime()).toBe(once);
    expect(once).toBeGreaterThanOrEqual(before);
    const resets = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.hold_add_reset"));
    expect(resets.filter((a) => (a.after as { solaRef?: string }).solaRef === "I9-DECL").length).toBeLessThanOrEqual(1);
  });
});

describe("Stripe webhook (long list item 9)", () => {
  let paidId = 0;
  beforeAll(async () => {
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "CONFIRMED", channel: "PHONE", eventDate: day(60), pickupDate: day(61), subtotalCents: 20000, totalCents: 20000, paidCents: 20000, paymentMethod: "stripe", stripePaymentId: "ch_i9", paymentResult: "approved" })
      .returning();
    paidId = o.id;
  });

  it("a wrong signing secret or an old signature: refused (400), nothing recorded", async () => {
    const ev = { type: "charge.refunded", data: { object: { id: "ch_i9", refunds: { data: [{ id: "re_i9_bad", amount: 500, status: "succeeded" }] } } } };
    expect((await stripePost(ev, "whsec_wrong")).status).toBe(400);
    const body = JSON.stringify(ev);
    const old = await stripeWebhook(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": stripeSign(body, "whsec_test", Math.floor(Date.now() / 1000) - 3600) } }));
    expect(old.status).toBe(400);
    expect((await get(paidId)).refundedCents).toBe(0);
  });

  it("the same refund notice twice (and its other kind of notice): recorded once, for Stripe's amount", async () => {
    const ev = { type: "charge.refunded", data: { object: { id: "ch_i9", refunds: { data: [{ id: "re_i9", amount: 2500, status: "succeeded" }] } } } };
    expect((await stripePost(ev)).status).toBe(200);
    expect((await stripePost(ev)).status).toBe(200);
    await stripePost({ type: "refund.created", data: { object: { id: "re_i9", amount: 2500, status: "succeeded", charge: "ch_i9", payment_intent: null } } });
    expect((await get(paidId)).refundedCents).toBe(2500);
    expect(await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.stripeRefundId, "re_i9"))).toHaveLength(1);
  });

  it("the same dispute notice twice, also two at the same moment: one dispute, one Owner email, one audit line", async () => {
    h.emails.length = 0;
    const ev = { type: "charge.dispute.created", data: { object: { id: "dp_i9", amount: 20000, reason: "fraudulent", status: "needs_response", charge: "ch_i9", evidence_details: { due_by: 1795000000 } } } };
    const both = await Promise.all([stripePost(ev), stripePost(ev)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await stripePost(ev)).status).toBe(200);
    expect(await db.select().from(schema.orderDisputes).where(eq(schema.orderDisputes.stripeDisputeId, "dp_i9"))).toHaveLength(1);
    expect(h.emails.filter((s) => s.startsWith("Dispute on order"))).toHaveLength(1);
    const lines = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "stripe.charge.dispute.created"), eq(schema.auditLog.entityId, String(paidId))));
    expect(lines).toHaveLength(1);
    // a real change (Stripe closes the dispute) is still recorded
    await stripePost({ type: "charge.dispute.closed", data: { object: { ...ev.data.object, status: "won" } } });
    const [d] = await db.select().from(schema.orderDisputes).where(eq(schema.orderDisputes.stripeDisputeId, "dp_i9"));
    expect(d.status).toBe("won");
  });

  it("Payments deep check item 17: the dispute alert follows its Owner alert route (Admin > Alerts)", async () => {
    const { ALERTS_KEY, OWNER_ALERT_LIST } = await import("@/lib/owner-alert-routes");
    expect(OWNER_ALERT_LIST.find((x) => x.id === "dispute")).toMatchObject({ today: "Email to the Owner" });
    process.env.ADMIN_PHONE = "+18455550100";
    await db.insert(schema.appSettings).values({ key: ALERTS_KEY, value: JSON.stringify({ routes: { dispute: { on: true, via: "both", staff: [] } }, infoTextPhone: "" }) as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: JSON.stringify({ routes: { dispute: { on: true, via: "both", staff: [] } }, infoTextPhone: "" }) as never } });
    h.emails.length = 0;
    h.texts.length = 0;
    await stripePost({ type: "charge.dispute.created", data: { object: { id: "dp_i9b", amount: 20000, reason: "fraudulent", status: "needs_response", charge: "ch_i9", evidence_details: { due_by: 1795000000 } } } });
    expect(h.emails.filter((x) => x.startsWith("Dispute on order"))).toHaveLength(1);
    expect(h.texts.filter((x) => x.startsWith("Dispute on order"))).toHaveLength(1);
    delete process.env.ADMIN_PHONE;
  });
});

describe("Payments deep check item 23: Stripe event store and Sola Process Again", () => {
  it("review fix: a copy still being handled (or one that crashed) answers 409, so Stripe retries and the event is never lost", async () => {
    const ev = { id: "evt_crash", type: "charge.dispute.created", data: { object: { id: "dp_crash", amount: 5000, reason: "fraudulent", status: "needs_response", charge: "ch_none", evidence_details: { due_by: 1795000000 } } } };
    // a first copy started and was cut off mid-way: its row stays "processing"
    const [row] = await db.insert(schema.auditLog).values({ action: "stripe.event", entityType: "stripe_event", entityId: "evt_crash", after: { status: "processing", type: ev.type } }).returning();
    const busy = await stripePost(ev);
    expect(busy.status).toBe(409);
    expect(await db.select().from(schema.orderDisputes).where(eq(schema.orderDisputes.stripeDisputeId, "dp_crash"))).toHaveLength(0);
    // Stripe retries later: over 10 minutes after the cut-off copy, it is handled
    await db.update(schema.auditLog).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(eq(schema.auditLog.id, row.id));
    expect((await stripePost(ev)).status).toBe(200);
    expect(await db.select().from(schema.orderDisputes).where(eq(schema.orderDisputes.stripeDisputeId, "dp_crash"))).toHaveLength(1);
    // and a repeat after that is the usual "already handled"
    expect(await (await stripePost(ev)).text()).toBe("ok (already handled)");
  });

  it("the same Stripe event id twice: handled once (the second answers ok and changes nothing)", async () => {
    const before = (await db.select().from(schema.orderDisputes)).length;
    const ev = { id: "evt_dc23", type: "charge.dispute.created", data: { object: { id: "dp_dc23", amount: 5000, reason: "fraudulent", status: "needs_response", charge: "ch_none", evidence_details: { due_by: 1795000000 } } } };
    expect((await stripePost(ev)).status).toBe(200);
    const again = await stripePost({ ...ev, data: { object: { ...ev.data.object, status: "won" } } });
    expect(await again.text()).toBe("ok (already handled)");
    const rows = await db.select().from(schema.orderDisputes).where(eq(schema.orderDisputes.stripeDisputeId, "dp_dc23"));
    expect(rows.map((r) => r.status)).toEqual(["needs_response"]);
    expect((await db.select().from(schema.orderDisputes)).length).toBe(before + 1);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "stripe.event"), eq(schema.auditLog.entityId, "evt_dc23")));
    expect(log.map((r) => (r.after as { status: string }).status)).toEqual(["done"]);
  });

  it("Process Again on a 500 notice records the payment from Sola's own report", async () => {
    const id = await waiting(15000);
    const [hit] = await db.insert(schema.auditLog).values({ action: "sola.webhook", entityType: "sola_webhook", entityId: invoiceFor(id), after: { invoice: invoiceFor(id), ref: "DC23-REF", status: 500, answer: "error", reason: "database error", signature: "decoded" } }).returning();
    const fetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "DC23-REF", xAmount: "150.00", xInvoice: invoiceFor(id), xCommand: "cc:sale", xEnteredDate: new Date().toLocaleString("sv-SE", { timeZone: "America/New_York" }) }] }))) as unknown as typeof fetch;
    const { reprocessSolaNotice } = await import("@/lib/sola-webhook-log");
    const r = await reprocessSolaNotice(hit.id, 1, { fetcher });
    expect(r.ok).toBe(true);
    const o = await get(id);
    expect([o.paidCents, o.solaRefNum]).toEqual([15000, "DC23-REF"]);
    // a notice that did not fail cannot be processed again
    const [ok] = await db.insert(schema.auditLog).values({ action: "sola.webhook", entityType: "sola_webhook", entityId: invoiceFor(id), after: { invoice: invoiceFor(id), status: 200, answer: "ok", signature: "decoded" } }).returning();
    expect((await reprocessSolaNotice(ok.id, 1, { fetcher })).ok).toBe(false);
  });
});
