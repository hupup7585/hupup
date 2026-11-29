import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 27, 9:00 AM, P32 (Stripe keypad, off today): the order was paid by the payment link while the caller
 * was typing the card on the keypad line; the keypad charge then went through too. The customer was sent the "paid"
 * text, email and receipt a second time, although the Owner's overpaid email says the customer was not sent another
 * notice. Now an overpayment sends the customer nothing new; the Owner is emailed to refund it. A first payment is
 * unchanged.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string; text: string }[],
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

async function newOrder(paid: boolean) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18457777585", email: "caller@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: paid ? "CONFIRMED" : "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, paidCents: paid ? 23247 : 0, paymentMethod: paid ? "sola" : null, solaRefNum: paid ? "WEB1" : null, holdExpiresAt: paid ? null : new Date(Date.now() + 600_000) })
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

describe("deep check 09:00 P32: a keypad charge on an order already paid", () => {
  it("no second paid email or receipt to the customer; the Owner is emailed to refund it", async () => {
    const o = await newOrder(true);
    await result(o, "ch_p32_dup");
    expect(h.emails.filter((e) => e.to === "caller@example.com")).toEqual([]);
    expect(h.emails.some((e) => e.to === "owner@example.com" && /already paid/i.test(e.subject))).toBe(true);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.paidCents).toBe(46494); // both payments recorded (the second to refund)
  });
  it("a first payment still sends the receipt", async () => {
    const o = await newOrder(false);
    await result(o, "ch_p32_first");
    expect(h.emails.filter((e) => e.to === "caller@example.com").length).toBe(1);
  });
});
