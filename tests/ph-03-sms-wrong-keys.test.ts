import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Phone consent steps, end to end through handleVoice, with the database and messaging mocked
 * (no database is touched). Checks what gets recorded and what the caller hears next.
 */

const h = vi.hoisted(() => ({
  session: { callSid: "CA1", fromNumber: "+18455550100", orderId: 7, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" },
  customer: null as null | { id: number; phone: string; smsOptOut: boolean; marketingOptIn: boolean },
  state: { transactional: null, marketing: null } as Record<string, { action: string; at: Date } | null>,
  recorded: [] as Record<string, unknown>[],
  sms: [] as { to: string; body: string; opts?: Record<string, unknown> }[],
  emails: [] as { to: string }[],
  messages: [] as Record<string, unknown>[],
  zones: [] as { phone: string; zone: string; source: string }[],
  terms: [] as Record<string, unknown>[],
  sendOk: true,
  promoMode: "owner_test" as "off" | "owner_test" | "live",
  promoRequests: [] as { to: string; how: string }[],
  promoResult: { sendConfirmation: true, reason: "pending_created" } as { sendConfirmation: boolean; reason: string },
}));

vi.mock("@/lib/db", async () => {
  const schema = await vi.importActual<typeof import("@/lib/db/schema")>("@/lib/db/schema");
  const chain = (): unknown =>
    new Proxy(() => undefined, {
      get: (_t, k) => (k === "transaction" ? (cb: (tx: unknown) => unknown) => cb(chain()) : k === "then" ? (res: (v: unknown) => void) => res(h.customer ? [h.customer] : []) : () => chain()),
      apply: () => chain(),
    });
  return { db: chain(), schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: { data?: Record<string, unknown> }) => {
    if (patch.data) h.session.data = { ...h.session.data, ...patch.data };
  },
}));
// The promo steps wait for Abraham's OK (they never play until approved); these tests check them as approved.
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const m = await orig<typeof import("@/lib/ivr/prompts")>();
  const approved = Object.fromEntries(Object.keys(m.PROMPTS).filter((k) => k.startsWith("promo_")).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }]));
  return { ...m, loadPromptOverrides: async () => approved };
});
vi.mock("@/lib/sms-consent", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms-consent")>()),
  consentState: async () => h.state,
  recordConsent: async (input: Record<string, unknown>) => {
    h.recorded.push(input);
    return 42;
  },
  setCustomerTimeZone: async (phone: string, zone: string, source: string) => {
    h.zones.push({ phone, zone, source });
    return true;
  },
}));
vi.mock("@/lib/phone-promo", async (orig) => ({ ...(await orig<typeof import("@/lib/phone-promo")>()), phonePromoMode: () => h.promoMode }));
vi.mock("@/lib/sms-reenroll", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms-reenroll")>()),
  requestPromoConfirmation: async (_tx: unknown, _c: unknown, to: string, how: string) => (h.promoRequests.push({ to, how }), h.promoResult),
}));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string, opts?: Record<string, unknown>) => {
    h.sms.push({ to, body, opts });
    return { sent: true };
  },
  sendEmail: async (to: string) => {
    h.emails.push({ to });
    return { sent: true };
  },
}));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (input: Record<string, unknown>) => {
    h.messages.push(input);
    return { sent: h.sendOk };
  },
}));
vi.mock("@/lib/settings", async (orig) => {
  const m = await orig<typeof import("@/lib/settings")>();
  return { ...m, getSettings: async () => ({ ...m.SETTING_DEFAULTS, ...((globalThis as { __st?: object }).__st ?? {}) }) };
});
vi.mock("@/lib/rental-terms", async (orig) => ({
  ...(await orig<typeof import("@/lib/rental-terms")>()),
  recordTermsAcceptance: async (input: Record<string, unknown>) => {
    h.terms.push(input);
    return 1;
  },
}));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  upsertCustomer: async () => 42,
  getOrderWithItems: async () => ({
    order: { id: 7, status: "HOLD", eventDate: "2026-11-15", pickupDate: "2026-11-16", subtotalCents: 25000 },
    items: [{ qty: 1, name: "Castle Bouncer" }],
  }),
  // The payment link reads the reservation as priced at checkout (KJ: $10 delivery + 8.125% tax)
  getPaymentGroup: async () => {
    const o = { order: { id: 7, status: "PENDING_PAYMENT", eventDate: "2026-11-15", pickupDate: "2026-11-16", subtotalCents: 25000, deliveryFeeCents: 1000, taxCents: 2113, totalCents: 28113, paidCents: 0 }, items: [{ qty: 1, name: "Castle Bouncer" }], customer: { id: 42 } };
    const due = (globalThis as { __due?: number }).__due ?? 28113;
    return { primary: o, orders: [o], due, paid: due === 0 }; // stand-in: nothing due here means fully paid
  },
}));

const { handleVoice } = await import("@/lib/ivr/flow");
const { PROMPTS } = await import("@/lib/ivr/prompts");
const { CONSENT_WORDING_VERSION } = await import("@/lib/sms-consent");

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body, callSid: "CA1", from: "+18455550100" });

beforeEach(() => {
  h.session.data = { name: "Yossi Friedman", address: "12 Forest Road, Kiryas Joel", phone: "+18455550100", termsAccepted: true };
  h.terms = [];
  h.customer = null;
  h.state = { transactional: null, marketing: null };
  h.recorded = [];
  h.sms = [];
  h.emails = [];
  h.messages = [];
  h.zones = [];
  h.promoMode = "owner_test";
  h.sendOk = true;
  h.promoRequests = [];
  h.promoResult = { sendConfirmation: true, reason: "pending_created" };
  process.env.ADMIN_PHONE = "+18455550100"; // owner test mode: this test caller is the Owner
  process.env.PUBLIC_BASE_URL = "https://hupup.vercel.app";
  process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
});

/* PH-03 (Dec 2, 2026): wrong keys on the order texts question (Box 49). Default 0 = no limit (today). */
const st = (o: object) => ((globalThis as { __st?: object }).__st = o);
const q = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("PH-03: order texts question, wrong keys", () => {
  it("0: no limit, the question again every time, nothing recorded (the value before P9)", async () => {
    st({ smsConsentWrongKeys: "0" });
    let xml = "";
    for (let i = 0; i < 6; i++) xml = await call("sms-consent-answer", { Digits: "2" }, `n=${i}&w=${i}`);
    expect(q(xml)).toBe("sms-consent?n=6&w=6");
    expect(h.recorded).toHaveLength(0);
  });
  it("3 then no texts: two repeats, the third wrong key finishes with no texts and goes on", async () => {
    st({ smsConsentWrongKeys: "3", smsConsentWrongThen: "no_texts" });
    expect(q(await call("sms-consent-answer", { Digits: "2" }))).toBe("sms-consent?n=1&w=1");
    expect(q(await call("sms-consent-answer", { Digits: "5" }, "n=1&w=1"))).toBe("sms-consent?n=2&w=2");
    expect(h.recorded).toHaveLength(0);
    const xml = await call("sms-consent-answer", { Digits: "7" }, "n=2&w=2");
    expect(h.recorded[0]).toMatchObject({ action: "declined" });
    expect(h.recorded.some((r) => r.action === "opt_in")).toBe(false);
    expect(h.session.data.smsConsent).toBe("no");
    expect(xml).toContain("/api/voice/finalize");
  });
  it("3 then operator: customer service is rung, nothing recorded (the cart stays held)", async () => {
    st({ smsConsentWrongKeys: "3", smsConsentWrongThen: "operator" });
    const xml = await call("sms-consent-answer", { Digits: "7" }, "n=2&w=2");
    expect(q(xml)).toBe("ring?k=4");
    expect(h.recorded).toHaveLength(0);
  });
  it("3 then no choice once: the no choice line and one more chance, then no texts", async () => {
    st({ smsConsentWrongKeys: "3", smsConsentWrongThen: "no_choice_once" });
    const one = await call("sms-consent-answer", { Digits: "7" }, "n=2&w=2");
    expect(one).toContain(PROMPTS.no_choice.text);
    expect(q(one)).toBe("sms-consent?n=3&w=2&nc=1");
    expect(await call("sms-consent", {}, "n=3&w=2&nc=1")).toContain("sms-consent-answer?n=3&amp;w=2&amp;nc=1");
    const two = await call("sms-consent-answer", { Digits: "7" }, "n=3&w=2&nc=1");
    expect(h.recorded[0]).toMatchObject({ action: "declined" });
    expect(two).toContain("/api/voice/finalize");
  });
  it("key 1 still means yes at any point", async () => {
    st({ smsConsentWrongKeys: "1", smsConsentWrongThen: "no_texts" });
    await call("sms-consent-answer", { Digits: "1" }, "n=0&w=0");
    expect(h.session.data.smsConsent).toBe("yes");
  });
});

/* P9 (Abraham, Dec 3, 2026, 9:02 PM ET): the default is now 3 wrong keys, then no texts and on to the order summary. */
describe("P9: Box 49 wrong-key limit (default 3)", () => {
  it("1 wrong key then 1: consent recorded", async () => {
    st({});
    const one = await call("sms-consent-answer", { Digits: "5" });
    expect(one).toContain(PROMPTS.not_valid.text);
    expect(q(one)).toBe("sms-consent?n=1&w=1");
    await call("sms-consent-answer", { Digits: "1" }, "n=1&w=1");
    expect(h.session.data.smsConsent).toBe("yes");
    expect(h.recorded.some((r) => r.action === "opt_in")).toBe(true);
  });
  it("3 wrong keys: not valid after 1 and 2, then no consent and Box 56 (the order summary)", async () => {
    st({});
    expect(await call("sms-consent-answer", { Digits: "5" })).toContain(PROMPTS.not_valid.text);
    expect(await call("sms-consent-answer", { Digits: "6" }, "n=1&w=1")).toContain(PROMPTS.not_valid.text);
    const third = await call("sms-consent-answer", { Digits: "7" }, "n=2&w=2");
    expect(third).not.toContain(PROMPTS.not_valid.text);
    expect(h.session.data.smsConsent).toBe("no");
    expect(h.recorded.some((r) => r.action === "opt_in")).toBe(false);
    expect(third).toContain("/api/voice/finalize");
  });
  it("no key: no consent, Box 56 (unchanged)", async () => {
    st({});
    const xml = await call("sms-consent-answer", {}, "none=1");
    expect(h.session.data.smsConsent).toBe("no");
    expect(xml).toContain("/api/voice/finalize");
  });
});
