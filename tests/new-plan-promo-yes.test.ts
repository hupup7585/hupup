import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* The promo question after a paid order (Abraham, Nov 26, 2026, approved wording): right after payment and the order
 * number lines, before the thank-you and goodbye. 1 = promotional texts only; pound or 5 seconds = skip, no change;
 * already opted in (or replied STOP): not asked. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAnp1", fromNumber: "+18455550188", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "ordered" },
  sent: [] as { to: string; body: string }[],
  overrides: {} as Record<string, unknown>,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }) } }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SEASONAL_JOIN_CONFIRM_TEXT } from "@/lib/seasonal-confirm";

// Line 8 (Abraham, Nov 26, 2026, 15:00 ET, replacing the 09:38 words): no pound key; 1 goes on to the which-number step
const ASK = "To stay informed, join our seasonal offers by text. You will never miss a deal, a special, or a new rental, with up to 5 messages a year. To sign up, press 1. To stop, you can reply stop at any time.";
let PHONE = "+18455550188";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAnp1", ...body }, callSid: "CAnp1", from: PHONE });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => plain(m[1]));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "");
const customer = async () => (await db.select().from(schema.customers).where(eq(schema.customers.phone, PHONE)))[0];
const marketing = async () => (await db.select().from(schema.smsConsents)).filter((r) => r.phone === PHONE && r.scope === "marketing");
let n = 0;

import { saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

/* New plan (Dec 3, 2026), Website-First spec 9 / Rental spec 11.2: promotional sign-up needs JOIN, then YES within 24
 * hours. Admin "phonePromoJoinMode": "keypad" (today, Abraham Dec 1) stays the default; "yes_text" is the switch. */
async function paidOrder() {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 20000, totalCents: 20000, paidCents: 20000, paymentStatus: "paid" } as never).returning();
  h.session.data = { placedOrderId: o.id };
}
const pending = async () => (await db.select().from(schema.smsReenrollRequests)).filter((r) => r.phone === PHONE && r.scope === "marketing");

beforeAll(() => {
  Object.assign(process.env, { PUBLIC_BASE_URL: "https://hupup.example" });
});
beforeEach(async () => {
  PHONE = `+1845556${String(1000 + n++)}`;
  h.sent.length = 0;
  h.overrides = {};
  await paidOrder();
});

describe("phonePromoJoinMode", () => {
  it("default is keypad (today): key 1 signs up at once", async () => {
    await saveSetting("phonePromoJoinMode" as never, "keypad" as never);
    const xml = await call("promo-consent-answer", { Digits: "1" });
    expect(said(xml)).toEqual([PROMPTS.promo_joined.text]);
    expect(await marketing()).toHaveLength(1);
    expect(await pending()).toHaveLength(0);
  });
  it("yes_text: key 1 only requests; the YES request is waiting and nothing is enrolled", async () => {
    await saveSetting("phonePromoJoinMode" as never, "yes_text" as never);
    const xml = await call("promo-consent-answer", { Digits: "1" });
    expect(said(xml)).toEqual([PROMPTS.promo_final.text]);
    expect(redirect(xml)).toBe("goodbye");
    expect(await marketing()).toHaveLength(0);
    expect((await customer())?.marketingOptIn ?? false).toBe(false);
    const p = await pending();
    expect(p).toHaveLength(1);
    expect(p[0].status).toBe("pending");
    expect(p[0].expiresAt.getTime() - p[0].requestedAt.getTime()).toBe(24 * 3600 * 1000);
    expect(p[0].startMessage).toContain("phone after paid order");
  });
  it("yes_text: a second key 1 while waiting sends no second request", async () => {
    await saveSetting("phonePromoJoinMode" as never, "yes_text" as never);
    await call("promo-consent-answer", { Digits: "1" });
    // audit: the second key 1 still hears "We just sent a text" (the text went out the first time)
    expect(said(await call("promo-consent-answer", { Digits: "1" }))).toEqual([PROMPTS.promo_final.text]);
    expect(await pending()).toHaveLength(1);
  });
  it("audit yes_text: no 'We just sent a text' when nothing was sent (an order-text YES request is waiting)", async () => {
    await saveSetting("phonePromoJoinMode" as never, "yes_text" as never);
    const [c] = await db.insert(schema.customers).values({ phone: PHONE, name: null } as never).returning();
    await db.insert(schema.smsReenrollRequests).values({ phone: PHONE, customerId: c.id, scope: "transactional", status: "pending", promptText: "test", requestedAt: new Date(), expiresAt: new Date(Date.now() + 3_600_000), startMessage: "test" } as never);
    const xml = await call("promo-consent-answer", { Digits: "1" });
    expect(said(xml)).not.toContain(PROMPTS.promo_final.text);
    expect(redirect(xml)).toBe("goodbye");
    expect(h.sent).toHaveLength(0);
  });
  it("the setting is in Admin with its choices and saves", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).phonePromoJoinMode).toBe("keypad");
    const { CHOICE_LABELS } = await import("@/lib/choice-labels");
    expect(Object.keys((CHOICE_LABELS as Record<string, object>).phonePromoJoinMode)).toEqual(["keypad", "yes_text"]);
    const def = configDef("phonePromoJoinMode")!;
    expect(def.label).toBe("After Payment, Line 8: How Key 1 Signs Up");
    expect(validateConfig(def, "yes_text").ok).toBe(true);
    expect(validateConfig(def, "other").ok).toBe(false);
  });
});
afterAll(async () => {
  await saveSetting("phonePromoJoinMode" as never, "keypad" as never);
});
