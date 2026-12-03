import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check item 56 (Abraham, Tue Dec 1, 2026, 5:00 PM ET): the caller chose the payment link by EMAIL and the email
   failed (a bad or misheard address, an email service error, or no order found). Never "We could not send the text".
   (1) the order is saved On Hold (the staff hold status, the phone link's hold time, shown in Admin), (2) the Owner is
   alerted, (3) the caller is offered to pay now on the call (the existing PhonePay steps). The offer's words (slot
   email_failed_pay_now) wait for Abraham's text and Hark's recording: hidden until then, the line as it is now.
   Simulated calls. */
const h = vi.hoisted(() => ({
  emails: [] as { to: string; subject: string }[],
  resendDown: false,
  overrides: {} as Record<string, unknown>,
  session: { callSid: "CA0607", fromNumber: "+18455550607", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "ordered", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  // a misheard address is refused by the email service; resendDown: the service itself fails
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: !h.resendDown && !/bad/.test(to) }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";
import { pendingOrder } from "./helpers/payment-check2-common";

const FROM = "+18455550607";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA0607", ...body }, callSid: "CA0607", from: FROM });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];
const ownerAlerted = () => h.emails.some((e) => e.to === "owner@example.test" && /payment link could not be sent/.test(e.subject));
const TEXT_LINE = "We could not send the text";

let n = 0;
async function emailStep(local: string, withOrder = true) {
  n++;
  const o = withOrder ? await pendingOrder(`2027-03-${String(n + 1).padStart(2, "0")}`, "CA0607") : undefined;
  h.session.data = { catLocal: local, catDomain: "gmail.com", emailFor: "pay", payOrder: o };
  return { o, xml: await call("catalog-final-choice", { Digits: "1" }) };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.SOLA_PHONEPAY_PIN = "1234";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  await saveSetting("solaPhonePayOn", true);
  await saveSetting("solaPhonePayOwnerOnly", true);
  await saveSetting("paymentTestNumbers", FROM);
});
afterEach(() => {
  h.emails = [];
  h.resendDown = false;
  h.overrides = {};
});

/* PH-06 / PH-07 (Dec 2, 2026): Admin "payEmailFailed", default "today" (item 56's lines). The order is On Hold in every choice. */
const choose = (m: string) => saveSetting("payEmailFailed" as never, m as never);

describe("PH-06 / PH-07: payment link email failed", () => {
  it("today: item 56 as built (no text line, on to promo-consent)", async () => {
    await choose("today");
    const { xml } = await emailStep("bad.address");
    expect(said(xml)).not.toContain(TEXT_LINE);
    expect(redirect(xml)).toBe("promo-consent");
  });
  it("silent: no line at all, even once the drafts are approved", async () => {
    await choose("silent");
    h.overrides = { email_failed_pay_now: { text: "Approved. To pay now, press 1.", approvedAt: new Date() }, link_failed_email: { text: "x", approvedAt: new Date() } };
    const { o, xml } = await emailStep("bad.address");
    expect(said(xml)).toBe("");
    expect(redirect(xml)).toBe("promo-consent");
    expect((await status(o!)).status).toBe("ON_HOLD");
  });
  it("text: the link by text instead", async () => {
    await choose("text");
    const { o, xml } = await emailStep("bad.address");
    expect(redirect(xml)).toBe(`tx-which?p=pay&o=${o}`);
    expect((await status(o!)).status).toBe("ON_HOLD");
  });
  it("operator: customer service, the order held", async () => {
    await choose("operator");
    const { o, xml } = await emailStep("bad.address");
    expect(redirect(xml)).toBe("ring?k=4");
    expect((await status(o!)).status).toBe("ON_HOLD");
    expect(ownerAlerted()).toBe(true);
  });
  it("retry: the email asked once more, then today's ending", async () => {
    await choose("retry");
    const { o, xml } = await emailStep("bad.address");
    expect(redirect(xml)).toBe(`catalog-email?p=pay&o=${o}`);
    expect(h.session.data).toMatchObject({ payEmailRetried: true, emailFor: "pay", payOrder: o });
    h.session.data = { ...h.session.data, catLocal: "bad.again", catDomain: "gmail.com" };
    const again = await call("catalog-final-choice", { Digits: "1" });
    expect(redirect(again)).toBe("promo-consent");
    h.session.data = {};
  });
  it("no order on the call: today's path in every choice", async () => {
    await choose("operator");
    const { xml } = await emailStep("sara.klein", false);
    expect(redirect(xml)).toBe("promo-consent");
  });
});
