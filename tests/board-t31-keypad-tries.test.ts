import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: { callSid: "CAmain", fromNumber: "+18457777585", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  emails: [] as { to: string; subject: string; text: string }[],
  rec: [] as string[],
  pauseFails: false,
}));
vi.mock("@/lib/call-recording", () => ({
  pauseRecording: async (sid: string) => {
    if (h.pauseFails) throw new Error("no recording to pause");
    h.rec.push(`pause ${sid}`);
  },
  resumeRecording: async (sid: string) => void h.rec.push(`resume ${sid}`),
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
import { handlePayVoice, _payLegToken } from "@/lib/stripe-pay-voice";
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

let orderId = 0;
async function newOrder(item?: { productId: number }) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18457777585", email: "caller@example.com" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-15", pickupDate: "2026-12-16", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 600_000) })
    .returning();
  if (item) await db.insert(schema.orderItems).values({ orderId: o.id, productId: item.productId, qty: 1, unitPriceCents: 20000 });
  return o.id;
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  Object.assign(process.env, ENV);
});
beforeEach(async () => {
  h.rec.length = 0;
  h.pauseFails = false;
  h.session.data = { email: "caller@example.com", recording: true };
  orderId = await newOrder();
});


/* Deep check T31 (2026-11-29-0300, phone, Stripe keypad, off today): with the Owner's card tries per call at 1 or 2,
   the first hand-off to the keypad still allowed 3 card tries. Now the hand-off carries the tries the call has left,
   signed with the order, and the keypad stops there (the hotline then sends the payment link, as before). */
const sub = (action: string, body: Record<string, string>, q = "") => handlePayVoice(action, new URLSearchParams(q), { AccountSid: "ACpay", CallSid: "CApay", ...body });
const sipOf = (xml: string) => xml.match(/<Sip[^>]*>([^<]+)<\/Sip>/)?.[1].replace(/&amp;/g, "&") ?? "";
const resultQuery = (xml: string) => (xml.match(/action="([^"]*\/api\/pay-voice\/result\?[^"]*)"/)?.[1] ?? "").replace(/&amp;/g, "&").split("?")[1] ?? "";
const retryQuery = (xml: string) => (xml.match(/action="([^"]*\/api\/pay-voice\/retry\?[^"]*)"/)?.[1] ?? "").replace(/&amp;/g, "&").split("?")[1] ?? "";
async function triesPerCall(n: number | null) {
  const { saveSetting, clearSettingsCache } = await import("@/lib/settings");
  await saveSetting("phonePayTriesPerCall" as never, (n ?? 3) as never);
  clearSettingsCache?.();
}
/** A whole hand-off: the hotline dials the keypad, the keypad starts, then every card is declined until it stops. */
async function cardsAllowed(): Promise<number> {
  const uri = sipOf(await mainCall("pay-keypad", {}, `o=${orderId}`));
  expect(uri).toContain("hupup-pay.sip.twilio.com");
  let xml = await sub("incoming", sipHeaders(uri));
  let cards = 0;
  for (let guard = 0; guard < 10 && xml.includes("<Pay "); guard++) {
    cards++;
    xml = await sub("result", { Result: "payment-connector-error", PaymentError: "card declined" }, resultQuery(xml));
    if (!xml.includes("<Gather")) break;
    xml = await sub("retry", { Digits: "1" }, retryQuery(xml));
  }
  return cards;
}

describe("deep check T31: the Stripe keypad allows only the card tries the call has left", () => {
  beforeEach(() => {
    h.session.data = { email: "caller@example.com" };
  });
  it("tries per call 1: one card, then back to the hotline (before: 3)", async () => {
    await triesPerCall(1);
    expect(await cardsAllowed()).toBe(1);
  });
  it("tries per call 2: two cards", async () => {
    await triesPerCall(2);
    expect(await cardsAllowed()).toBe(2);
  });
  it("tries per call 3 (default): three cards, as before; 5: three, then two on the second hand-off", async () => {
    await triesPerCall(null);
    expect(await cardsAllowed()).toBe(3);
    await triesPerCall(5);
    h.session.data = { email: "caller@example.com" };
    expect(await cardsAllowed()).toBe(3);
    expect(await cardsAllowed()).toBe(2);
    await triesPerCall(null);
  });
  it("the limit cannot be raised on the way: a hand-off for 1 try with its limit removed or changed is refused", async () => {
    const one = paySipUri(orderId, "CAmain", process.env, 1);
    expect(one).toContain("X-Hup-Max=1");
    expect(verifyPaySip(sipHeaders(one))).toMatchObject({ orderId, maxTries: 1 });
    expect(verifyPaySip(sipHeaders(one.replace("&X-Hup-Max=1", "")))).toBeNull();
    expect(verifyPaySip(sipHeaders(one.replace("X-Hup-Max=1", "X-Hup-Max=2")))).toBeNull();
    expect(paySipUri(orderId, "CAmain")).not.toContain("X-Hup-Max"); // 3: the link as before
  });
});
