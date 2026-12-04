import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check item 56 (Abraham, Tue Dec 1, 2026, 5:00 PM ET): the caller chose the payment link by EMAIL and the email
   failed (a bad or misheard address, an email service error, or no order found). Never "We could not send the text".
   (1) the order is saved On Hold (the staff hold status, the phone link's hold time, shown in Admin), (2) the Owner is
   alerted, (3) the caller is offered to pay now on the call (the existing PhonePay steps). The offer's words (slot
   email_failed_pay_now) wait for Abraham's text and Hark's recording: hidden until then, the line as it is now.
   Simulated calls. */
const h = vi.hoisted(() => ({
  emails: [] as { to: string; subject: string }[],
  texts: [] as { to: string; body: string }[],
  resendDown: false,
  overrides: {} as Record<string, unknown>,
  session: { callSid: "CA56", fromNumber: "+18455550156", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "ordered", startedAt: new Date() },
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
  sendSms: async (to: string, body: string) => (h.texts.push({ to, body }), { sent: true }),
  // a misheard address is refused by the email service; resendDown: the service itself fails
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: !h.resendDown && !/bad/.test(to) }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";
import { pendingOrder } from "./helpers/payment-check2-common";

const FROM = "+18455550156";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA56", ...body }, callSid: "CA56", from: FROM });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];
const ownerAlerted = () => h.emails.some((e) => e.to === "owner@example.test" && /payment link could not be sent/.test(e.subject));
const TEXT_LINE = "We could not send the text";

let n = 0;
async function emailStep(local: string, withOrder = true) {
  n++;
  const o = withOrder ? await pendingOrder(`2027-03-${String(n + 1).padStart(2, "0")}`, "CA56") : undefined;
  h.session.data = { catLocal: local, catDomain: "gmail.com", emailFor: "pay", payOrder: o };
  return { o, xml: await call("catalog-final-choice", { Digits: "1" }) };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.ADMIN_PHONE = "+18455550100";
  process.env.SOLA_PHONEPAY_PIN = "1234";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  await saveSetting("solaPhonePayOn", true);
  await saveSetting("solaPhonePayOwnerOnly", true);
  await saveSetting("paymentTestNumbers", FROM);
});
afterEach(() => {
  h.emails = [];
  h.texts = [];
  h.resendDown = false;
  h.overrides = {};
});

describe("item 56: the payment link email failed", () => {
  it("a bad or misheard address: the order On Hold (the phone link's hold time), the Owner alerted, never the text line", async () => {
    const { o, xml } = await emailStep("bad.address");
    const order = await status(o!);
    expect(order.status).toBe("ON_HOLD");
    expect(order.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(ownerAlerted()).toBe(true);
    expect(said(xml)).not.toContain(TEXT_LINE);
    expect(redirect(xml)).toBe("promo-consent");
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, o!));
    expect(hist.some((x) => x.toStatus === "ON_HOLD" && /payment link email could not be sent/.test(x.reason ?? ""))).toBe(true);
  });

  it("an email service error: the same (On Hold, Owner alerted, never the text line)", async () => {
    h.resendDown = true;
    const { o, xml } = await emailStep("sara.klein");
    expect((await status(o!)).status).toBe("ON_HOLD");
    expect(ownerAlerted()).toBe(true);
    expect(said(xml)).not.toContain(TEXT_LINE);
  });

  it("no order found on the call: the Owner alerted, never the text line (nothing to hold)", async () => {
    const { xml } = await emailStep("sara.klein", false);
    expect(ownerAlerted()).toBe(true);
    expect(said(xml)).not.toContain(TEXT_LINE);
    expect(redirect(xml)).toBe("promo-consent");
  });

  it("P6 (Abraham, Dec 3, 2026, exact words): the pay-now offer plays; 1 = automated card payment; Abraham gets a text with the order number and the caller's phone", async () => {
    const LINE = "We could not send you the link by email right now, but your order is saved and on hold for you. To pay now with our easy automated payment system, press 1.";
    expect(PROMPTS.email_failed_pay_now.text).toBe(LINE);
    expect(PROMPTS.email_failed_pay_now).not.toMatchObject({ pending: true });
    const { o, xml } = await emailStep("bad.address");
    expect(said(xml)).toContain(LINE);
    expect(xml).toContain(`email-failed-pay?o=${o}`);
    const pay = await call("email-failed-pay", { Digits: "1" }, `o=${o}`);
    expect(redirect(pay)).toBe(`phonepay-go?o=${o}&n=1`);
    const t = h.texts.filter((x) => x.to === "+18455550100");
    expect(t).toHaveLength(1);
    expect(t[0].body).toMatch(/^Hup Up Attractions: the payment link email failed\. Order #\d+, caller /);
    expect(t[0].body).toContain("5550156");
  });

  it("audit: the Owner can turn that text off in Messages and triggers > Owner alerts (on by default)", async () => {
    await saveSetting("ownerAlertRoutes" as never, JSON.stringify({ routes: { pay_link_email_failed_text: { on: false, via: "text", staff: [] } }, infoTextPhone: "" }) as never);
    await emailStep("bad.address");
    expect(h.texts.filter((x) => x.to === "+18455550100")).toHaveLength(0);
    expect(ownerAlerted()).toBe(true); // the email to the Owner still goes
    await saveSetting("ownerAlertRoutes" as never, "" as never);
  });

  it("once approved (Admin wording): the offer plays; 1 = back to Payment pending and the existing PhonePay steps; no key = on", async () => {
    h.overrides = { email_failed_pay_now: { text: "Approved words. To pay now with your card on this call, press 1.", approvedAt: new Date() } };
    const { o, xml } = await emailStep("bad.address");
    expect(said(xml)).toContain("To pay now with your card on this call, press 1.");
    expect(xml).toContain(`email-failed-pay?o=${o}`);
    expect(redirect(xml)).toBe("promo-consent"); // no key: on, as today
    const pay = await call("email-failed-pay", { Digits: "1" }, `o=${o}`);
    expect(redirect(pay)).toBe(`phonepay-go?o=${o}&n=1`);
    expect((await status(o!)).status).toBe("PENDING_PAYMENT");
    expect(redirect(await call("email-failed-pay", { Digits: "5" }, `o=${o}`))).toBe("promo-consent");
  });

  it("pay now resumes only this call's own hold: an expired hold stays On Hold with no history line", async () => {
    h.overrides = { email_failed_pay_now: { text: "Approved words. To pay now with your card on this call, press 1.", approvedAt: new Date() } };
    const { o } = await emailStep("bad.address");
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o!));
    await call("email-failed-pay", { Digits: "1" }, `o=${o}`);
    expect((await status(o!)).status).toBe("ON_HOLD");
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, o!));
    expect(hist.some((x) => x.toStatus === "PENDING_PAYMENT" && /pay now by card/.test(x.reason ?? ""))).toBe(false);
  });

  it("pay now never touches a day put On Hold by staff or by another call", async () => {
    h.overrides = { email_failed_pay_now: { text: "Approved words. To pay now with your card on this call, press 1.", approvedAt: new Date() } };
    const { o } = await emailStep("bad.address");
    // another call (another CallSid) presses 1 for this order: not its hold
    await handleVoice({ action: "email-failed-pay", query: new URLSearchParams(`o=${o}`), body: { CallSid: "CA57", Digits: "1" }, callSid: "CA57", from: FROM });
    expect((await status(o!)).status).toBe("ON_HOLD");
    // a day staff put On Hold (no phone audit line): untouched
    n++;
    const staff = await pendingOrder(`2027-03-${String(n + 1).padStart(2, "0")}`, "CA56");
    await db.update(schema.orders).set({ status: "ON_HOLD", holdExpiresAt: new Date(Date.now() + 3_600_000) }).where(eq(schema.orders.id, staff));
    await call("email-failed-pay", { Digits: "1" }, `o=${staff}`);
    expect((await status(staff)).status).toBe("ON_HOLD");
  });

  it("Dec 4 question (Admin payNowNoCardGo): pay now chosen but no card payment on the call: as today by default; operator or a text instead", async () => {
    await saveSetting("solaPhonePayOn", false); // no card payment on this call
    const LINE = PROMPTS.email_failed_pay_now.text;
    const today = await emailStep("bad.address");
    expect(said(today.xml)).not.toContain(LINE);
    expect(redirect(today.xml)).toBe("promo-consent");
    await saveSetting("payNowNoCardGo" as never, "operator" as never);
    const op = await emailStep("bad.address");
    expect(redirect(op.xml)).toBe("ring?k=4");
    expect((await status(op.o!)).status).toBe("ON_HOLD");
    await saveSetting("payNowNoCardGo" as never, "text" as never);
    const tx = await emailStep("bad.address");
    expect(redirect(tx.xml)).toBe(`tx-which?p=pay&o=${tx.o}`);
    await saveSetting("payNowNoCardGo" as never, "today" as never);
    await saveSetting("solaPhonePayOn", true);
  });
});
