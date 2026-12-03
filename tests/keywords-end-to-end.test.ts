import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Texting keywords end to end (Hark for Abraham, Dec 2, 2026, 8:20 PM ET, Other section item 8): STOP, HELP, JOIN and
 * NOPROMO (and START, the Owner's extra words, a plain sentence with stop in it, and a repeated webhook) from the
 * incoming Twilio webhook body through handleInboundSms to the customer record, the consent log and the reply. In-memory
 * database; nothing is sent. (tests/sms.int.test.ts covers the same against a real database when one is set.)
 */
const h = vi.hoisted(() => ({ sent: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (x: { to: string; body: string; event?: string }) => (h.sent.push(x), { sent: true, messageId: 0 }),
}));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearSettingsCache } from "@/lib/settings";
import { HELP_REPLY, NOPROMO_CONFIRMATION, OPT_OUT_CONFIRMATION, handleInboundSms } from "@/lib/sms-inbound";
import { publishNow } from "@/lib/setting-publish";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
let n = 0;
let phone = "";
const text = (Body: string, sid?: string) => handleInboundSms({ From: phone, To: "+18454157585", Body, MessageSid: sid ?? `SMkw${++n}` });
const cust = async () => (await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0];
const consents = async (action: string) => (await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.action, action as never)))).length;

beforeEach(() => {
  phone = `+1845555${String(1000 + ++n).slice(-4)}`;
  h.sent = [];
  delete process.env.SMS_TERMS_V2;
  delete process.env.VERCEL_ENV;
});

describe("STOP", () => {
  it("STOP stops every text: opt-out saved and logged; Twilio sends its own confirmation (no second one from us)", async () => {
    const r = await text("Stop");
    expect([r.keyword, r.reply]).toEqual(["stop", null]);
    expect((await cust()).smsOptOut).toBe(true);
    expect((await cust()).marketingOptIn).toBe(false);
    expect(await consents("opt_out")).toBeGreaterThan(0);
  });
  it("a clear sentence ('please stop texting me') stops too, with our one confirmation", async () => {
    const r = await text("Please stop texting me");
    expect([r.keyword, r.reply]).toEqual(["stop", OPT_OUT_CONFIRMATION]);
    expect((await cust()).smsOptOut).toBe(true);
  });
  it("Twilio's retry of the same STOP is not handled twice", async () => {
    await text("STOP", "SMkw-dupe");
    const before = await consents("opt_out");
    const again = await text("STOP", "SMkw-dupe");
    expect(again.keyword).toBe(null);
    expect(await consents("opt_out")).toBe(before);
    expect((await db.select().from(schema.messages).where(eq(schema.messages.twilioSid, "SMkw-dupe"))).length).toBe(1);
  });
  it("an Owner's extra STOP word works like STOP, with our one confirmation", async () => {
    await publishNow("extraStopWords", "QUITIT", null, "test");
    clearSettingsCache();
    const r = await text("quitit");
    expect([r.keyword, r.reply]).toEqual(["stop", OPT_OUT_CONFIRMATION]);
    expect((await cust()).smsOptOut).toBe(true);
  });
  it("START after STOP turns texts back on", async () => {
    await text("STOP");
    const r = await text("START");
    expect(r.keyword).toBe("start");
    expect((await cust()).smsOptOut).toBe(false);
  });
});

describe("HELP", () => {
  it("HELP: Twilio answers the exact word itself (no double reply); the number is not changed", async () => {
    const r = await text("help");
    expect([r.keyword, r.reply]).toEqual(["help", null]);
    expect((await cust()).smsOptOut).toBe(false);
  });
  it("an Owner's extra HELP word gets our HELP reply (names the business, phone and STOP)", async () => {
    await publishNow("extraHelpWords", "HELPME", null, "test");
    clearSettingsCache();
    const r = await text("Helpme!");
    expect([r.keyword, r.reply]).toEqual(["help", HELP_REPLY]);
    expect(HELP_REPLY).toMatch(/Hup Up Attractions.*\(845\) 777-7585.*STOP/);
  });
});

describe("NOPROMO", () => {
  it("NOPROMO stops promotions only: order texts keep coming; one confirmation", async () => {
    await db.insert(schema.customers).values({ phone, name: "Sara", marketingOptIn: true });
    const r = await text("NOPROMO");
    expect([r.keyword, r.reply]).toEqual(["nopromo", NOPROMO_CONFIRMATION]);
    const c = await cust();
    expect([c.marketingOptIn, c.smsOptOut]).toEqual([false, false]);
    expect(await consents("opt_out")).toBeGreaterThan(0);
  });
  it("NOPROMO never undoes a STOP (no confirmation to a stopped number)", async () => {
    await text("STOP");
    const r = await text("NOPROMO");
    expect(r.reply).toBe(null);
    expect((await cust()).smsOptOut).toBe(true);
  });
  it("a sentence with stop in it ('stop the promos') stops promotions only", async () => {
    await db.insert(schema.customers).values({ phone, name: "Leah", marketingOptIn: true });
    const r = await text("Can you stop the promos");
    expect(r.keyword).toBe("nopromo");
    expect((await cust()).smsOptOut).toBe(false);
  });
});

describe("JOIN", () => {
  it("the SMS Terms with JOIN are live on the site", async () => {
    const { SMS_TERMS_V2_LIVE, smsTermsV2Active } = await import("@/lib/sms-terms-v2");
    expect(SMS_TERMS_V2_LIVE).toBe(true);
    expect(smsTermsV2Active({})).toBe(true);
  });
  it("JOIN signs up for promotions right away (also after a STOP)", async () => {
    await text("STOP");
    const r = await text("join");
    expect(r.keyword).toBe("join");
    expect((await cust()).marketingOptIn).toBe(true);
    expect(await consents("opt_in")).toBeGreaterThan(0);
  });
});
