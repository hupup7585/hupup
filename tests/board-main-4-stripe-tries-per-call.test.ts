import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone work board, main 4 (moved to the website column, Nov 29, 2026; latent while Stripe is off): star on box 141 hands
   the call to the Stripe keypad again; the card tries of one hotline call are counted across hand-offs, so a caller gets
   at most 3 card tries per call (before: 3 per hand-off). A simulated keypad call on a real call record. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { _payLegToken, handlePayVoice } from "@/lib/stripe-pay-voice";
import { paySipUri } from "@/lib/phone-pay";

const ENV = { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" };
beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  Object.assign(process.env, ENV);
});
const sipHeaders = (uri: string) => Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
const qs = (url: string) => new URLSearchParams(url.replace(/&amp;/g, "&").split("?")[1] ?? "");
const resultUrl = (xml: string) => xml.match(/<Pay [^>]*action="([^"]+)"/)?.[1] ?? "";
const retryUrl = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1] ?? "";

async function setup(mainSid: string) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-05-12", pickupDate: "2027-05-13", subtotalCents: 20000, deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 600_000) })
    .returning();
  await db.insert(schema.callSessions).values({ callSid: mainSid, fromNumber: "+18457777585", data: {} });
  return o.id;
}
/** One hand-off to the keypad; each card try is declined. Returns how many card entries were offered. */
async function handOff(orderId: number, mainSid: string, legSid: string): Promise<number> {
  let xml = await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: legSid, ...sipHeaders(paySipUri(orderId, mainSid)) });
  let offered = 0;
  for (let guard = 0; guard < 10 && xml.includes("<Pay "); guard++) {
    offered++;
    xml = await handlePayVoice("result", qs(resultUrl(xml)), { AccountSid: "ACpay", CallSid: legSid, Result: "payment-connector-error", PaymentError: "card_declined", PaymentCardNumber: "xxxx-xxxx-xxxx-0002" });
    if (!xml.includes("<Gather ")) break; // tries used up: back to the hotline
    xml = await handlePayVoice("retry", qs(retryUrl(xml)), { AccountSid: "ACpay", CallSid: legSid, Digits: "1" });
  }
  return offered;
}

describe("Stripe keypad: card tries per hotline call, across hand-offs (board main 4)", () => {
  it("first hand-off: 3 declined tries; star on box 141 hands it over again: no 4th card entry", async () => {
    const orderId = await setup("CAmain4a");
    expect(await handOff(orderId, "CAmain4a", "CAleg1")).toBe(3);
    expect(await handOff(orderId, "CAmain4a", "CAleg2")).toBe(0);
    const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, "CAmain4a"));
    expect((s.data as Record<string, unknown>).stripeTries).toBe(3);
  });
  it("one declined try, then the link menu, then star: the second hand-off gets only the 2 tries left", async () => {
    const orderId = await setup("CAmain4b");
    // one try, then 2 (not 1) at the retry question: back to the hotline
    let xml = await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: "CAleg3", ...sipHeaders(paySipUri(orderId, "CAmain4b")) });
    xml = await handlePayVoice("result", qs(resultUrl(xml)), { AccountSid: "ACpay", CallSid: "CAleg3", Result: "payment-connector-error", PaymentError: "card_declined" });
    await handlePayVoice("retry", qs(retryUrl(xml)), { AccountSid: "ACpay", CallSid: "CAleg3", Digits: "2" });
    expect(await handOff(orderId, "CAmain4b", "CAleg4")).toBe(2);
  });
  it("a single hand-off is as before: the third try can still pay", async () => {
    const orderId = await setup("CAmain4c");
    let xml = await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: "CAleg5", ...sipHeaders(paySipUri(orderId, "CAmain4c")) });
    for (let i = 0; i < 2; i++) {
      xml = await handlePayVoice("result", qs(resultUrl(xml)), { AccountSid: "ACpay", CallSid: "CAleg5", Result: "payment-connector-error", PaymentError: "card_declined" });
      xml = await handlePayVoice("retry", qs(retryUrl(xml)), { AccountSid: "ACpay", CallSid: "CAleg5", Digits: "1" });
    }
    expect(xml).toContain("<Pay ");
    expect(qs(resultUrl(xml)).get("n")).toBe("3");
    expect(_payLegToken(orderId, "CAleg5")).toBe(qs(resultUrl(xml)).get("t"));
  });
});
