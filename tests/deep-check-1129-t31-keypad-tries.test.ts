import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Deep check 03:00 T31 (board deep-check item 6): the Stripe keypad (off on live) counts its card tries against the
 * call's tries per call (Admin, Payments). Before the fix, with 1 or 2 tries per call the first hand-off still allowed 3
 * cards. Simulated: the hand-off step on the hotline call, then the payment line's incoming, a declined card and the
 * caller pressing 1 to try again. In-memory database; nothing is dialed or charged.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: false }), sendEmail: async () => ({ sent: true }) }));

process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { handlePayVoice, _payLegToken } from "@/lib/stripe-pay-voice";
import { paySipUri } from "@/lib/phone-pay";
import { saveSetting } from "@/lib/settings";

const ENV = { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" };
const mainCall = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAmain" }, callSid: "CAmain", from: h.session.fromNumber });
const sub = (action: string, body: Record<string, string>, q = "") => handlePayVoice(action, new URLSearchParams(q), { AccountSid: "ACpay", CallSid: "CApay", ...body });
const sipHeaders = (uri: string) => Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
const resultQuery = (xml: string) => new URL(xml.match(/action="([^"]*\/api\/pay-voice\/result[^"]*)"/)![1].replace(/&amp;/g, "&")).searchParams.toString();

let orderId = 0;
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_PHONE = "+18457777585";
  Object.assign(process.env, ENV);
});
beforeEach(async () => {
  h.session.data = { email: "caller@example.com" };
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18457777585" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", subtotalCents: 20000, deliveryFeeCents: 0, taxCents: 0, totalCents: 20000, holdExpiresAt: new Date(Date.now() + 600_000) })
    .returning();
  orderId = o.id;
});

async function declineThenRetry(): Promise<string> {
  expect(await mainCall("pay-keypad", `o=${orderId}`)).toContain("<Sip");
  const pay = await sub("incoming", sipHeaders(paySipUri(orderId, "CAmain")));
  const q = resultQuery(pay);
  const declined = await sub("result", { Result: "payment-connector-error", PaymentError: "card_declined", PaymentCardNumber: "xxxx-0002" }, q);
  return declined;
}

describe("T31: keypad card tries follow the tries per call", () => {
  it("1 try per call: after one declined card the keypad ends (no 'press 1 to try again')", async () => {
    await saveSetting("phonePayTriesPerCall" as never, 1 as never);
    const xml = await declineThenRetry();
    expect(xml).not.toContain("/api/pay-voice/retry"); // before the fix: offered a second card
    expect(xml).toContain("<Hangup/>");
  });
  it("3 tries per call (today's setting): a declined card can be tried again, as before", async () => {
    await saveSetting("phonePayTriesPerCall" as never, 3 as never);
    const xml = await declineThenRetry();
    expect(xml).toContain("/api/pay-voice/retry");
    expect(_payLegToken).toBeTypeOf("function");
  });
});
