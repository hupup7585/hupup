import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Hark for Abraham (Nov 30, 2026, 10:13 PM ET), urgent: "When the order is finished, it is not saved as paid. It just
 * saves as waiting payment." Every way an order can be paid in full must leave it Confirmed (not Awaiting payment), with
 * the paid amount, no balance and a Status History line saying it was paid and how; a part payment keeps its balance.
 * Paths: Sola notice (pay page, payment link, New booking card, Charge card now), the pay page return (/paid, Sola's
 * own report), Sola PhonePay on the phone, Stripe on the phone keypad, Record payment in Admin, and the payment sweep.
 */
const h = vi.hoisted(() => ({ session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async () => ({ sent: true }),
}));

process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid, orderNumber } from "@/lib/orders";
import { processSolaNotice } from "@/lib/sola-notice";
import { confirmFromSola } from "@/lib/sola-confirm";
import { sweepSolaSales } from "@/lib/sola-sweep";
import { checkPhonePayTry } from "@/lib/sola-phonepay";
import { handlePayVoice, _payLegToken, _payAmountToken } from "@/lib/stripe-pay-voice";
import { payState } from "@/lib/pay-label";

const TOTAL = 23247;
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "sola_test";
  Object.assign(process.env, { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" });
});

async function waiting(channel: "PHONE" | "POS" | "WEB" = "PHONE") {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 5 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Test Customer", phone: "+18457777585", email: "customer@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel, customerId: cu.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: TOTAL, holdExpiresAt: new Date(Date.now() + 20 * 60_000) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const paidLine = async (id: number) =>
  (await db.select().from(schema.orderStatusHistory).where(and(eq(schema.orderStatusHistory.orderId, id), eq(schema.orderStatusHistory.toStatus, "CONFIRMED"))))[0]?.reason ?? null;
async function expectPaidInFull(id: number, how: RegExp) {
  const o = await order(id);
  expect(o.status).toBe("CONFIRMED");
  expect(o.paidCents).toBe(TOTAL);
  expect(payState(o)).toMatchObject({ due: 0, state: "Paid in full" });
  expect(o.holdExpiresAt).toBeNull();
  expect(await paidLine(id)).toMatch(how);
}
const solaFields = (id: number, ref: string, cents = TOTAL) => ({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xAuthAmount: (cents / 100).toFixed(2), xRefNum: ref, xMaskedCardNumber: "4xxxxxxxxxxx1111" });

describe("a full payment saves the order as paid, on every path", () => {
  it("Sola notice (pay page, payment link, New booking card)", async () => {
    const id = await waiting("WEB");
    expect((await processSolaNotice(solaFields(id, "PS-1"))).status).toBe(200);
    await expectPaidInFull(id, /^Paid \$232\.47 by sola/);
  });

  it("Charge card now in Admin (Sola's notice for the staff card page)", async () => {
    const id = await waiting("POS");
    await db.insert(schema.auditLog).values({ action: "order.staff_card_started", entityType: "order", entityId: String(id), after: { cents: TOTAL, partial: false } });
    await processSolaNotice(solaFields(id, "PS-2"));
    await expectPaidInFull(id, /^Paid \$232\.47 by sola/);
  });

  it("pay page return (/paid): Sola's own report when the notice never came", async () => {
    const id = await waiting("WEB");
    const r = await confirmFromSola(id, { source: "/paid", txns: [{ refNum: "PS-3", amountCents: TOTAL, at: new Date(), invoice: `HU-${orderNumber(id)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale" }] });
    expect(r.result).toBe("recorded");
    await expectPaidInFull(id, /^Paid \$232\.47 by sola/);
  });

  it("the payment sweep (Orders list, Dashboard, hourly job)", async () => {
    const id = await waiting("POS");
    const r = await sweepSolaSales("test", { env: { SOLA_API_KEY: "x" }, txns: [{ refNum: "PS-4", amountCents: TOTAL, at: new Date(), invoice: `HU-${orderNumber(id)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale" }] });
    expect(r.recorded).toEqual([id]);
    await expectPaidInFull(id, /^Paid \$232\.47 by sola/);
  });

  it("Sola PhonePay on the phone", async () => {
    const id = await waiting("PHONE");
    const now = Date.now();
    const [t] = await db.insert(schema.phonepayAttempts).values({ orderId: id, callSid: "CApaid", tryNumber: 1, amountCents: TOTAL, startedAt: new Date(now - 60_000) }).returning();
    const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
    const fetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "PP-1", xAmount: (TOTAL / 100).toFixed(2), xEnteredDate: eastern(new Date(now - 20_000)), xInvoice: "8457777585" }] }))) as unknown as typeof fetch;
    expect((await checkPhonePayTry(id, t.id, TOTAL, { fetcher, waitMs: 0 })).result).toBe("paid");
    await expectPaidInFull(id, /^Paid \$232\.47 by sola_phonepay/);
  });

  it("Stripe on the phone keypad", async () => {
    const id = await waiting("PHONE");
    await handlePayVoice("result", new URLSearchParams(`o=${id}&n=1&t=${_payLegToken(id, "CApay")}&c=${TOTAL}&ca=${_payAmountToken(id, "CApay", TOTAL)}`), { AccountSid: "ACpay", CallSid: "CApay", Result: "success", PaymentConfirmationCode: "ch_paid_1", PaymentCardNumber: "xxxx-xxxx-xxxx-4242", PaymentCardType: "visa" });
    await expectPaidInFull(id, /^Paid \$232\.47 by stripe/);
  });

  it("Record payment in Admin (cash, check, card)", async () => {
    for (const method of ["cash", "check", "sola"]) {
      const id = await waiting("POS");
      await markPaid(id, TOTAL, method, method === "sola" ? `RP-${Math.random()}` : null);
      await expectPaidInFull(id, new RegExp(`^Paid \\$232\\.47 by ${method}`));
    }
  });

  it("two payments that add up to the total: the second one confirms it", async () => {
    const id = await waiting("POS");
    await db.insert(schema.auditLog).values({ action: "order.staff_card_started", entityType: "order", entityId: String(id), after: { cents: 10000, partial: true } });
    await processSolaNotice(solaFields(id, "PS-5a", 10000));
    const part = await order(id);
    expect(part.status).toBe("PENDING_PAYMENT"); // a part payment staff chose: still waiting for the rest
    expect(payState(part)).toMatchObject({ paid: 10000, due: TOTAL - 10000, state: "Paid $100 · $132.47 due" });
    await markPaid(id, TOTAL - 10000, "cash");
    await expectPaidInFull(id, /^Paid \$132\.47 by cash/);
  });
});
