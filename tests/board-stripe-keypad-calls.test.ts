import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Whole simulated calls through the Stripe keypad (off by default; Owner test numbers only) (Admin session, Nov 29, 2026, phone only, tests only) (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
 * played the way Twilio plays it (tests/helpers/call-driver.ts): every Redirect followed, every menu answered with the
 * scripted key (null = no key), every Dial and Record answered. A call must never crash (tech_error), never dead-end
 * (a step with no way on), never loop, and must end with a hang-up or with the caller still on a menu.
 * The clock is an ordinary open weekday: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { mkdirSync, writeFileSync } from "node:fs";
process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const OUT = process.env.PHONE_CALLS_OUT; // optional: write every transcript there (for review)
let n = 0;
const run = async (name: string, keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}): Promise<CallResult> => {
  // each step takes a few seconds of the caller's time (the no-key and silence rules count real seconds)
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAfull${++n}`, from: `+184555${String(60000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); }, ...extra });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  if (OUT) writeFileSync(`${OUT}/${String(n).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");

// up to the cart with one item: book (1), category, item, date, confirm
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
// checkout: name, house, zip, street, no unit, address correct, no instructions, text updates, terms
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  if (OUT) mkdirSync(OUT, { recursive: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // the business calendar follows the call's clock
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});


const ENV = { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" };
const OWNER = "+18457777585";
beforeAll(async () => {
  Object.assign(process.env, ENV);
  process.env.ADMIN_PHONE = OWNER;
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("phoneCardProvider" as never, "stripe" as never);
});
const CHECK = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
import { handlePayVoice } from "@/lib/stripe-pay-voice";
const sipHeaders = (uri: string) => Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));

/** A whole call from the Owner's test number to the Stripe keypad; the payment leg answers with `result`. */
async function stripeCall(name: string, result: Record<string, string>, keysAfter: (string | null)[]) {
  let uri = "";
  let paidLeg = "";
  const r = await run(name, [...SOFT_HOP, ...CHECK, null, ...keysAfter], {
    from: OWNER,
    dial: (st) => {
      uri = (st.xml.match(/<Sip[^>]*>([^<]+)<\/Sip>/)?.[1] ?? "").replace(/&amp;/g, "&");
      return { DialCallStatus: "completed" };
    },
    before: async (action) => {
      vi.setSystemTime(new Date(Date.now() + 8000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
      if (action === "pay-done" && uri && !paidLeg) {
        // the payment subaccount's own leg: <Pay> for the order, then Stripe's result
        paidLeg = await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: `${name}-pay`, ...sipHeaders(uri) });
        const act = new URL((paidLeg.match(/<Pay [^>]*action="([^"]+)"/)?.[1] ?? "https://x/?").replace(/&amp;/g, "&"));
        await handlePayVoice("result", act.searchParams, { AccountSid: "ACpay", CallSid: `${name}-pay`, ...result });
      }
    },
  });
  ok(r);
  expect(uri, "dialed the payment line").toMatch(/^sip:pay@hupup-pay\.sip\.twilio\.com/);
  expect(paidLeg).toMatch(/<Pay [^>]*paymentConnector="Stripe_Connector"/);
  return r;
}

describe("Stripe keypad: whole calls from the Owner's test number", () => {
  it("approved: the approved lines, the order paid by Stripe (last 4 only)", async () => {
    const r = await stripeCall("stripe-ok", { Result: "success", PaymentConfirmationCode: "ch_full1", PaymentCardNumber: "xxxx-xxxx-xxxx-4242", PaymentCardType: "visa" }, [null, null, null, null]);
    expect(heard(r)).toContain("Your payment was approved");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAfull1"));
    expect(o.paidCents).toBe(o.totalCents);
    expect(o.paymentMethod).toBe("stripe");
    expect(o.cardLast4).toBe("4242");
  });
  it("declined: back on the hotline, the payment link instead (text), nothing paid", async () => {
    const r = await stripeCall("stripe-declined", { Result: "payment-connector-error", PaymentError: "card_declined", PaymentCardNumber: "xxxx-xxxx-xxxx-0002" }, ["1", "1", null, null]);
    expect(visited(r)).toContain("paylink");
    expect(heard(r)).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAfull2"));
    expect(o.paidCents).toBe(0);
    expect(o.paymentResult).toBe("declined");
  });
  it("a caller who is not on the Owner's test list never gets the keypad (Sola's line or the link)", async () => {
    const r = await run("stripe-not-owner", [...SOFT_HOP, ...CHECK, "0", "1", "1", null], { from: "+18455551299" });
    ok(r);
    expect(visited(r)).not.toContain("pay-keypad");
  });
});
