import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Hark for Abraham, Nov 30, 2026, 10:21 and 10:23 PM ET (part of "paid orders stay Awaiting payment"):
 *  - a payment link paid in full is closed (the page shows the paid confirmation, the pay action takes nothing more);
 *  - every approved gateway payment is saved on the order by itself: Ref #, amount, Card (Sola) / Card (Stripe), card
 *    brand and last 4, time and where it came from, listed on the order like a payment recorded by hand;
 *  - a notice with no Sola reference is flagged for staff, never marked paid;
 *  - a part payment shows Partly paid with its balance; each part keeps its own Ref #;
 *  - the same notice twice, or before / after the customer's return to /paid, is counted once;
 *  - the sweep records older approved sales too, never orders 1094, 1097, 1100 or 1101 (recorded by hand).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string }[],
}));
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
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
}));

process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getPaymentGroup, orderNumber } from "@/lib/orders";
import { processSolaNotice } from "@/lib/sola-notice";
import { confirmFromSola } from "@/lib/sola-confirm";
import { recordedFromSola, sweepSolaSales } from "@/lib/sola-sweep";
import { checkPhonePayTry } from "@/lib/sola-phonepay";
import { handlePayVoice, _payLegToken, _payAmountToken } from "@/lib/stripe-pay-voice";
import { orderPayments } from "@/lib/order-payments";
import { linkPaidInFull } from "@/lib/pay-link-state";
import { StatusBadge } from "@/components/StatusBadge";

const TOTAL = 23247;
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "sola_test";
  Object.assign(process.env, { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" });
});

async function waiting(channel: "PHONE" | "POS" = "PHONE", id?: number) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 5 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Test Customer", phone: "+18457777585", email: "customer@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ ...(id ? { id } : {}), status: "PENDING_PAYMENT", channel, customerId: cu.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: TOTAL, holdExpiresAt: new Date(Date.now() + 20 * 60_000) })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const notice = (id: number, ref: string, cents = TOTAL, extra: Record<string, string> = {}) => ({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xAuthAmount: (cents / 100).toFixed(2), xRefNum: ref, xMaskedCardNumber: "4xxxxxxxxxxx1111", xCardType: "Visa", ...extra });
const txn = (id: number, ref: string, at = new Date(), cents = TOTAL) => ({ refNum: ref, amountCents: cents, at, invoice: `HU-${orderNumber(id)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale" });

describe("the payment link closes once it is paid", () => {
  it("approved on the link: Confirmed, paid, the link closed (paid confirmation, no pay form), the Ref # saved", async () => {
    const id = await waiting();
    const g0 = (await getPaymentGroup(id))!;
    expect(linkPaidInFull(g0)).toBe(false); // open: the pay form shows
    await processSolaNotice(notice(id, "PL-1"));
    const o = await order(id);
    expect([o.status, o.paidCents, o.solaRefNum]).toEqual(["CONFIRMED", TOTAL, "PL-1"]);
    expect(linkPaidInFull((await getPaymentGroup(id))!)).toBe(true); // opened again: the paid confirmation
    expect(await orderPayments(id)).toEqual([expect.objectContaining({ cents: TOTAL, way: "Card (Sola)", ref: "PL-1", card: "Visa ending 1111", source: "Payment link" })]);
    // the page shows Abraham's approved paid line instead of the form, and the pay action only takes a day still waiting
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(page).toContain("linkPaidInFull(group)");
    expect(page).toMatch(/paidInFull \? <p className="font-semibold" data-link-paid>\{String\(\(await getSettings\(\)\)\.paidConfirmedLine/);
    expect(readFileSync("src/app/pay/[orderId]/actions.ts", "utf8")).toContain('if (!group.orders.some((d) => d.order.status === "PENDING_PAYMENT")) return { error: "This order is not waiting for payment. Please call us." };');
  });

  it("the same notice twice: counted once (one payment, one Ref #)", async () => {
    const id = await waiting();
    await processSolaNotice(notice(id, "PL-2"));
    await processSolaNotice(notice(id, "PL-2"));
    expect((await order(id)).paidCents).toBe(TOTAL);
    expect((await orderPayments(id)).length).toBe(1);
  });

  it("the notice before the customer's return to /paid, and after it: counted once either way", async () => {
    const a = await waiting();
    await processSolaNotice(notice(a, "PL-3"));
    expect((await confirmFromSola(a, { source: "/paid", txns: [txn(a, "PL-3")] })).result).toBe("none");
    const b = await waiting();
    expect((await confirmFromSola(b, { source: "/paid", txns: [txn(b, "PL-4")] })).result).toBe("recorded");
    expect((await processSolaNotice(notice(b, "PL-4"))).status).toBe(200);
    for (const id of [a, b]) {
      const o = await order(id);
      expect([o.status, o.paidCents]).toEqual(["CONFIRMED", TOTAL]);
      expect((await orderPayments(id)).length).toBe(1);
    }
  });

  it("a notice with no Sola reference: flagged for staff (Needs attention, Owner emailed), never marked paid", async () => {
    const id = await waiting();
    h.emails.length = 0;
    const r = await processSolaNotice(notice(id, ""));
    expect(await r.text()).toBe("flagged (no reference)");
    const o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["NEEDS_ATTENTION", 0]);
    expect(h.emails.some((e) => /no reference/.test(e.subject))).toBe(true);
    expect(await orderPayments(id)).toEqual([]);
  });
});

describe("every approved gateway payment saves its own record", () => {
  it("Charge card now (staff card entry): Ref #, Card (Sola), the card, 'Staff card entry'", async () => {
    const id = await waiting("POS");
    await db.insert(schema.auditLog).values({ action: "order.staff_card_started", entityType: "order", entityId: String(id), after: { cents: TOTAL, partial: false } });
    await processSolaNotice(notice(id, "SC-1"));
    expect(await orderPayments(id)).toEqual([expect.objectContaining({ ref: "SC-1", way: "Card (Sola)", card: "Visa ending 1111", source: "Staff card entry" })]);
  });

  it("Sola PhonePay: Ref #, Card (Sola), 'Phone'", async () => {
    const id = await waiting();
    const now = Date.now();
    const [t] = await db.insert(schema.phonepayAttempts).values({ orderId: id, callSid: "CAref", tryNumber: 1, amountCents: TOTAL, startedAt: new Date(now - 60_000) }).returning();
    const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
    const fetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "PP-9", xAmount: (TOTAL / 100).toFixed(2), xEnteredDate: eastern(new Date(now - 20_000)), xInvoice: "8457777585", xMaskedCardNumber: "5xxxxxxxxxxx4444", xCardType: "MasterCard" }] }))) as unknown as typeof fetch;
    expect((await checkPhonePayTry(id, t.id, TOTAL, { fetcher, waitMs: 0 })).result).toBe("paid");
    expect(await orderPayments(id)).toEqual([expect.objectContaining({ ref: "PP-9", way: "Card (Sola)", card: "MasterCard ending 4444", source: "Phone" })]);
  });

  it("Stripe keypad: the Stripe payment id as the Ref #, Card (Stripe), 'Phone'; never the Sola reference", async () => {
    const id = await waiting();
    await handlePayVoice("result", new URLSearchParams(`o=${id}&n=1&t=${_payLegToken(id, "CApay")}&c=${TOTAL}&ca=${_payAmountToken(id, "CApay", TOTAL)}`), { AccountSid: "ACpay", CallSid: "CApay", Result: "success", PaymentConfirmationCode: "ch_ref_1", PaymentCardNumber: "xxxx-xxxx-xxxx-4242", PaymentCardType: "visa" });
    const o = await order(id);
    expect([o.status, o.stripePaymentId, o.solaRefNum]).toEqual(["CONFIRMED", "ch_ref_1", null]);
    expect(await orderPayments(id)).toEqual([expect.objectContaining({ ref: "ch_ref_1", way: "Card (Stripe)", card: "visa ending 4242", source: "Phone" })]);
  });

  it("part payments: each keeps its own Ref #; the order shows Partly paid with the balance until it is paid in full", async () => {
    const id = await waiting("POS");
    await db.insert(schema.auditLog).values({ action: "order.staff_card_started", entityType: "order", entityId: String(id), after: { cents: 10000, partial: true } });
    await processSolaNotice(notice(id, "PT-1", 10000));
    let o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["PENDING_PAYMENT", 10000]);
    expect(renderToStaticMarkup(StatusBadge({ status: o.status, paidCents: o.paidCents }))).toContain("Partly paid");
    expect(renderToStaticMarkup(StatusBadge({ status: o.status, paidCents: 0 }))).not.toContain("Partly paid");
    await db.insert(schema.auditLog).values({ action: "order.staff_card_started", entityType: "order", entityId: String(id), after: { cents: TOTAL - 10000, partial: false } });
    await processSolaNotice(notice(id, "PT-2", TOTAL - 10000));
    o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", TOTAL]);
    expect((await orderPayments(id)).map((p) => [p.cents, p.ref])).toEqual([[10000, "PT-1"], [TOTAL - 10000, "PT-2"]]);
  });
});

describe("orders paid in Sola but still waiting: the sweep records them (never a hand-recorded order)", () => {
  it("a sale from Nov 29, 7:15 PM on is recorded, with status before and after; an older one is only listed for Hark; 1100 and 1101 are left for the hand record", async () => {
    const recent = await waiting("POS");
    const old = await waiting("POS");
    const o100 = await waiting("POS", 100);
    const o101 = await waiting("POS", 101);
    const after = new Date("2026-11-30T17:00:00Z"); // Monday noon, after Nov 29, 7:15 PM
    const before = new Date("2026-11-25T18:00:00Z"); // Wednesday, before it
    const now = new Date("2026-12-01T03:30:00Z");
    const txns = [txn(recent, "NEW-1", after), txn(old, "OLD-1", before), txn(o100, "MM-100", after), txn(o101, "MM-101", after)];
    const r = await sweepSolaSales("hourly job", { env: { SOLA_API_KEY: "x" }, now, lookBackDays: 45, txns });
    expect(r.recorded).toEqual([recent]);
    expect([(await order(recent)).status, (await order(recent)).paidCents]).toEqual(["CONFIRMED", TOTAL]);
    for (const id of [old, o100, o101]) expect((await order(id)).paidCents).toBe(0);
    const { unrecordedSales } = await import("@/lib/sola-sweep");
    expect((await unrecordedSales(txns)).map((u) => [u.refNum, u.auto, u.handRecorded])).toEqual(
      expect.arrayContaining([["OLD-1", false, false], ["MM-100", false, true], ["MM-101", false, true]]),
    );
    const list = await recordedFromSola();
    expect(list.find((x) => x.refNum === "NEW-1")).toMatchObject({ orderNumber: orderNumber(recent), customer: "Test Customer", cents: TOTAL, beforeStatus: "PENDING_PAYMENT", afterStatus: "CONFIRMED" });
  });
});

describe("the payment list says where each card payment came from (audit, Dec 1, 2026)", () => {
  it("an order booked on the website: 'Website'", async () => {
    const id = await waiting("PHONE");
    await db.update(schema.orders).set({ channel: "WEB" }).where(eq(schema.orders.id, id));
    await processSolaNotice(notice(id, "WEB-1"));
    expect(await orderPayments(id)).toEqual([expect.objectContaining({ ref: "WEB-1", way: "Card (Sola)", source: "Website" })]);
  });
});
