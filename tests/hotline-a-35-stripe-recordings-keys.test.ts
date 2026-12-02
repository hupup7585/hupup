import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Hotline Deep Check A item 35 (Dec 2026): the Stripe keypad payment lines play their uploaded recordings (they were
 * always the computer voice), and after a decline pound or a wrong key gets "not a valid selection" and the question
 * again instead of counting as no key. (Harness from item 34:)
 *
 * Item 34 (Dec 2026): the Stripe keypad claimed the payment ID before the money was recorded; a run
 * that stopped in between left the ID claimed and no money on the order, so a repeat of the result counted nothing while
 * the card was charged. The money is now recorded first. (Harness from bug 4:)
 *
 * Bug 4 (Dec 1, 2026, Hark for Abraham): a Stripe keypad charge on an order that already carries another Stripe payment
 * claimed nothing, so it was never recorded: no money on the order, no overpaid email to the Owner, while the card was
 * charged. Setup copied from the P32 test below.
 *
 * (P32 for reference) Deep check Nov 27, 9:00 AM, P32 (Stripe keypad, off today): the order was paid by the payment link while the caller
 * was typing the card on the keypad line; the keypad charge then went through too. The customer was sent the "paid"
 * text, email and receipt a second time, although the Owner's overpaid email says the customer was not sent another
 * notice. Now an overpayment sends the customer nothing new; the Owner is emailed to refund it. A first payment is
 * unchanged.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string; text: string }[],
  failOnce: false,
  overrides: {} as Record<string, { text: string | null; audioUrl: string | null }>,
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/orders", async (orig) => {
  const real = await orig<typeof import("@/lib/orders")>();
  return {
    ...real,
    markGroupPaid: async (...a: Parameters<typeof real.markGroupPaid>) => {
      if (h.failOnce) {
        h.failOnce = false;
        throw new Error("the run stopped (time-out)");
      }
      return real.markGroupPaid(...a);
    },
  };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: false }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

process.env.STRIPE_PHONE_PAY_MODE = "owner_test"; // Stripe is the off-by-default backup since Nov 14, 2026 (Sola PhonePay is main)
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { handlePayVoice, _payLegToken, _payAmountToken } from "@/lib/stripe-pay-voice";
import { keypadPayFor, payLast4, paySipUri, verifyPaySip } from "@/lib/phone-pay";

const ENV = {
  TWILIO_PAY_ACCOUNT_SID: "ACpay",
  TWILIO_PAY_AUTH_TOKEN: "pay-token",
  TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com",
  TWILIO_PAY_SIP_USERNAME: "hotline",
  TWILIO_PAY_SIP_PASSWORD: "pw",
};
const mainCall = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAmain", ...body }, callSid: "CAmain", from: h.session.fromNumber });
const sipHeaders = (uri: string) => Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

async function newOrder(paid: boolean, stripeId: string | null = null) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18457777585", email: "caller@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: paid ? "CONFIRMED" : "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, paidCents: paid ? 23247 : 0, paymentMethod: paid ? (stripeId ? "stripe" : "sola") : null, solaRefNum: paid && !stripeId ? "WEB1" : null, stripePaymentId: stripeId, holdExpiresAt: paid ? null : new Date(Date.now() + 600_000) })
    .returning();
  return o.id;
}
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
  Object.assign(process.env, ENV);
});
beforeEach(() => {
  h.emails.length = 0;
  h.session.data = { email: "caller@example.com" };
});
const result = (o: number, code: string) =>
  handlePayVoice("result", new URLSearchParams(`o=${o}&n=1&t=${_payLegToken(o, "CApay")}&c=23247&ca=${_payAmountToken(o, "CApay", 23247)}`), { AccountSid: "ACpay", CallSid: "CApay", Result: "success", PaymentConfirmationCode: code, PaymentCardNumber: "xxxx-xxxx-xxxx-4242", PaymentCardType: "visa" });

const declined = (o: number, extra: Record<string, string> = {}) =>
  handlePayVoice("result", new URLSearchParams(`o=${o}&n=1&t=${_payLegToken(o, "CApay")}`), { AccountSid: "ACpay", CallSid: "CApay", Result: "payment-connector-error", PaymentError: "card_declined", ...extra });
const retry = (o: number, digits: string | undefined, r = 0) =>
  handlePayVoice("retry", new URLSearchParams(`o=${o}&n=1${r ? `&r=${r}` : ""}&t=${_payLegToken(o, "CApay")}`), { AccountSid: "ACpay", CallSid: "CApay", ...(digits === undefined ? {} : { Digits: digits }) });

describe("item 35: Stripe keypad recordings and keys", () => {
  it("an uploaded recording of the declined line plays (not the computer voice); the menu takes pound as a key", async () => {
    const o = await newOrder(false);
    h.overrides = { pay_declined: { text: null, audioUrl: "https://rec.example/pay_declined.mp3" } };
    const xml = await declined(o);
    expect(xml).toContain("<Play>https://rec.example/pay_declined.mp3</Play>");
    expect(xml).not.toContain("did not go through");
    expect(xml).toMatch(/<Gather [^>]*finishOnKey=""/);
    h.overrides = {};
  });
  it("the card steps play their recordings too", async () => {
    const o = await newOrder(false);
    h.overrides = { pay_card_number: { text: null, audioUrl: "https://rec.example/card.mp3" } };
    const xml = await handlePayVoice("retry", new URLSearchParams(`o=${o}&n=1&t=${_payLegToken(o, "CApay")}`), { AccountSid: "ACpay", CallSid: "CApay", Digits: "1" });
    expect(xml).toContain("<Play>https://rec.example/card.mp3</Play>");
    h.overrides = {};
  });
  it("pound or a wrong key after a decline: 'not a valid selection' and the question again (not the payment link)", async () => {
    const o = await newOrder(false);
    for (const k of ["#", "7"]) {
      const xml = await retry(o, k);
      expect(xml).toContain("Sorry, that is not a valid selection.");
      expect(xml).toContain("did not go through");
      expect(xml).toMatch(/<Gather /);
    }
    expect(await retry(o, "7", 2)).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>'); // third wrong key: back to the hotline
  });
  it("2, star or no key: back to the hotline (its payment link menu), as before", async () => {
    const o = await newOrder(false);
    for (const k of ["2", "*", undefined]) expect(await retry(o, k)).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  });
});
