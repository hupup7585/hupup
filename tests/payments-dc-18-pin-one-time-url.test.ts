import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Payments deep check (Dec 2, 2026) item 18: with phonePayPinOneTimeUrl on, the Sola PIN is not in the line's TwiML;
 * Sola's side fetches the key tones once from a signed short-lived URL. Second fetch, bad signature or late fetch:
 * <Hangup/>. Off (default): the key tones go as today.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { ONE_TIME_DIGITS_TTL_MS, oneTimeDigitsParams, phonePayDirectDial, verifyOneTimeDigits } from "@/lib/sola-phonepay";
import twilio from "twilio";

const PIN = "4321";
let orderId = 0;
let attemptId = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_PHONEPAY_PIN = PIN;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 5, active: true }).returning())[0].id;
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: "2027-07-01", channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: "CApin1" });
  if (!r.ok) throw new Error("no hold");
  orderId = r.orderId;
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId, callSid: "CApin1", amountCents: 12345 }).returning();
  attemptId = a.id;
});
const q = (p: Record<string, string | number>) => new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)]));
const call = (action: string, query: URLSearchParams) => handleVoice({ action, query, body: { CallSid: "CAleg1" }, callSid: "CAleg1", from: "+18455550100" });

describe("Payments deep check item 18: Sola PIN from a one-time URL", () => {
  it("is Off by default (today: the key tones are in the answer)", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phonePayPinOneTimeUrl).toBe(false);
    const xml = await call("pay-leg", q({ a: attemptId }));
    expect(xml).toMatch(new RegExp(`digits="w*${PIN}#`));
    const vr = new twilio.twiml.VoiceResponse();
    phonePayDirectDial(vr as never, { number: "+18005550000", digits: "1234w5", action: "https://x/done" });
    expect(vr.toString()).toContain('sendDigits="1234w5"');
  });

  it("On: the pay leg holds only a signed link; the first fetch plays the tones, the second hangs up", async () => {
    await saveSetting("phonePayPinOneTimeUrl" as never, true as never);
    const leg = await call("pay-leg", q({ a: attemptId }));
    expect(leg).not.toContain(PIN);
    const link = leg.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/&amp;/g, "&") ?? "";
    expect(link).toContain("/api/voice/pay-digits?");
    const params = new URL(link).searchParams;
    const first = await call("pay-digits", params);
    expect(first).toMatch(new RegExp(`digits="w*${PIN}#`));
    expect(first).toContain("pay-leg-wait");
    const second = await call("pay-digits", params);
    expect(second).toContain("<Hangup/>");
    expect(second).not.toContain(PIN);
    const used = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "payment.pin_url_used"));
    expect(used).toHaveLength(1);
    await saveSetting("phonePayPinOneTimeUrl" as never, false as never);
  });

  it("a wrong signature, a changed attempt or a late link hangs up", async () => {
    const p = oneTimeDigitsParams(attemptId, "dial");
    expect(await call("pay-digits", q({ ...p, sg: "0".repeat(32) }))).toContain("<Hangup/>");
    expect(await call("pay-digits", q({ ...p, a: attemptId + 1 }))).toContain("<Hangup/>");
    const old = oneTimeDigitsParams(attemptId, "dial", Date.now() - ONE_TIME_DIGITS_TTL_MS - 1000);
    expect(verifyOneTimeDigits(q(old))).toBeNull();
    expect(await call("pay-digits", q(old))).toContain("<Hangup/>");
    // the real one still works once (Sola's answered call: tones only, then the call joins)
    const ok = await call("pay-digits", q(p));
    expect(ok).toMatch(new RegExp(`digits="w*${PIN}#`));
    expect(ok).not.toContain("pay-leg-wait");
  });

  it("On: the direct dial uses the Number url instead of sendDigits", () => {
    const vr = new twilio.twiml.VoiceResponse();
    phonePayDirectDial(vr as never, { number: "+18005550000", digits: "1234w5", action: "https://x/done", digitsUrl: "https://x/api/voice/pay-digits?a=1" });
    const xml = vr.toString();
    expect(xml).not.toContain("sendDigits");
    expect(xml).toContain('url="https://x/api/voice/pay-digits?a=1"');
  });
});
