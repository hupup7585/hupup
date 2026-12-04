import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Hark's phone batch for Abraham (Dec 3, 2026, 11:53 PM ET) and its addendum (Dec 4, 12:00 AM ET): the Terms step's
 * press 1, P11 (payment link email failed), key 8 for a number that replied STOP, the catalog email failed keys, the
 * technical error and after-hours voicemail words, P16 (one Shabbos cut-off) and no Friday-only line. Simulated calls.
 */
const h = vi.hoisted(() => ({
  emails: [] as { to: string; subject: string; text: string }[],
  texts: [] as { to: string; body: string; event?: string }[],
  smsOk: true,
  emailOk: true,
  session: { callSid: "CAd3", fromNumber: "+18455550301", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (to: string, body: string, o?: { event?: string }) => (h.texts.push({ to, body, event: o?.event }), { sent: h.smsOk }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: h.emailOk && !/bad/.test(to) }),
}));

import { and, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { reserveItem } from "@/lib/orders";
import { sendTermsLinkAfterStart } from "@/lib/terms-link";
import { pendingOrder } from "./helpers/payment-check2-common";

const FROM = "+18455550301";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAd3", ...body }, callSid: "CAd3", from: FROM });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const LINK_SENT = "Thank you. A link to our Terms and Conditions has been sent to you. Please review it at your convenience. By pressing pound, you agree to our Terms and Conditions. To continue with your booking, press pound.";
const STOPPED = PROMPTS.consent_stopped.text;

let day = 0;
async function holdOrder(customerEmail?: string) {
  day++;
  const p = (await db.select().from(schema.products).limit(1))[0]?.id ?? (await db.insert(schema.products).values({ name: "Castle", slug: `castle-${day}`, priceCents: 10000, stock: 50, active: true } as never).returning())[0].id;
  const r = await reserveItem({ orderId: null, productId: p, qty: 1, eventDate: `2027-04-${String(day + 1).padStart(2, "0")}`, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 900_000), callSid: "CAd3" });
  if (!r.ok) throw new Error("no hold");
  if (customerEmail !== undefined) {
    const [c] = await db.insert(schema.customers).values({ name: "Test", phone: FROM, email: customerEmail || null } as never).returning();
    await db.update(schema.orders).set({ customerId: c.id }).where(eq(schema.orders.id, r.orderId));
  }
  h.session.orderId = r.orderId;
  h.session.data = { dayOrderIds: [r.orderId], phone: FROM };
  return r.orderId;
}
const stopNumber = async (on: boolean) => {
  await db.update(schema.customers).set({ smsOptOut: on }).where(eq(schema.customers.phone, FROM));
  const any = await db.select().from(schema.customers).where(eq(schema.customers.phone, FROM));
  if (on && !any.length) await db.insert(schema.customers).values({ name: "", phone: FROM, smsOptOut: true } as never);
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
});
beforeEach(async () => {
  // every earlier record with this number: no email, not stopped (orders still point at them, so they stay)
  await db.update(schema.customers).set({ email: null, smsOptOut: false, phone: "+18455559999" }).where(eq(schema.customers.phone, FROM));
});
afterEach(() => {
  h.emails = [];
  h.texts = [];
  h.smsOk = true;
  h.emailOk = true;
});

describe("Terms step, press 1 (Abraham, Dec 3, 2026)", () => {
  it("the switches: the new flow on, the email-or-text Terms line off until the final Terms are in", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.termsLinkFlowV2, d.termsLineEmailOrText, d.stoppedLinkByEmail]).toEqual([true, false, true]);
    expect(PROMPTS.terms_link_sent.text).toBe(LINK_SENT);
    expect(PROMPTS.terms_notice_v3.text).toBe("By pressing pound, you agree to our Terms and Conditions. They are available at hup up attractions dot com slash terms. To get the link by email or text message, press 1. To continue, press pound.");
  });

  it("an allowed number gets the text; the one-text request is recorded (its own scope, not order-text consent)", async () => {
    const o = await holdOrder();
    const xml = await call("terms-answer", { Digits: "1" });
    expect(redirect(xml)).toBe("terms-link-sent");
    expect(h.texts.filter((t) => t.event === "terms_link")).toHaveLength(1);
    expect(h.texts[0].body).toContain("/terms");
    const rows = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "terms_link.text_request"), eq(schema.auditLog.entityId, FROM)));
    expect(rows).toHaveLength(1);
    expect((rows[0].after as { wording: string }).wording).toContain("Pressed 1 on the Terms step");
    expect((rows[0].after as { orderId: number }).orderId).toBe(o);
    const t = (await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, FROM), eq(schema.smsConsents.scope, "transactional"))));
    expect(t).toHaveLength(0);
    expect(said(await call("terms-link-sent"))).toBe(LINK_SENT);
  });

  it("a STOP number with an email on file: the opt-out line, then the link by email; never a text", async () => {
    await holdOrder("dina@gmail.com");
    await stopNumber(true);
    const xml = await call("terms-answer", { Digits: "1" });
    expect(said(xml)).toContain(STOPPED);
    expect(redirect(xml)).toBe("terms-link-sent");
    expect(h.emails.map((e) => e.to)).toEqual(["dina@gmail.com"]);
    expect(h.emails[0].text).toContain("/terms");
    expect(h.texts).toHaveLength(0);
  });

  it("a STOP number with no email: the key 8 email steps, then the link by email and the sent line", async () => {
    await holdOrder("");
    await stopNumber(true);
    const xml = await call("terms-answer", { Digits: "1" });
    expect(said(xml)).toContain(STOPPED);
    expect(redirect(xml)).toBe("catalog-email?p=terms");
    h.session.data = { ...h.session.data, catLocal: "rivky", catDomain: "gmail.com" };
    const fin = await call("catalog-final-choice", { Digits: "1" });
    expect(redirect(fin)).toBe("terms-link-sent");
    expect(h.emails.map((e) => e.to)).toEqual(["rivky@gmail.com"]);
  });

  it("START (or START then YES) within 24 hours texts the link once; after 24 hours nothing", async () => {
    await holdOrder("");
    await stopNumber(true);
    await call("terms-answer", { Digits: "1" });
    expect(await sendTermsLinkAfterStart(FROM)).toBe(true);
    expect(await sendTermsLinkAfterStart(FROM)).toBe(false);
    expect(h.texts.filter((t) => t.event === "terms_link_after_start")).toHaveLength(1);
    // a new request, then START 25 hours later: nothing
    await call("terms-answer", { Digits: "1" }, "n=0");
    expect(await sendTermsLinkAfterStart(FROM, new Date(Date.now() + 25 * 3600_000))).toBe(false);
    // the hook: START and YES call it (sms-inbound)
    expect(readFileSync("src/lib/sms-inbound.ts", "utf8")).toContain("sendTermsLinkAfterStart(from)");
  });

  it("a failed text or email never plays the sent line: the went_wrong handling", async () => {
    await holdOrder();
    h.smsOk = false;
    const xml = await call("terms-answer", { Digits: "1" });
    expect(said(xml)).not.toContain("has been sent");
    expect(said(xml)).toBe(PROMPTS.went_wrong.text);
    expect(redirect(xml)).toBe("menu");
    await holdOrder("bad@x.com");
    await stopNumber(true);
    const x2 = await call("terms-answer", { Digits: "1" });
    expect(said(x2)).not.toContain("has been sent");
    expect(said(x2)).toContain(PROMPTS.went_wrong.text);
  });

  it("pound after the sent line accepts the Terms and goes on; a wrong key or 1 again never replays the full Terms line", async () => {
    const o = await holdOrder();
    await call("terms-answer", { Digits: "1" });
    expect(redirect(await call("terms-answer", { Digits: "1" }, "ls=1"))).toBe("terms-link-sent"); // no second text
    expect(h.texts).toHaveLength(1);
    expect(redirect(await call("terms-answer", { Digits: "5" }, "ls=1"))).toBe("terms-link-sent?n=1");
    expect(redirect(await call("terms-answer", { Digits: "#" }, "ls=1"))).toBe("finalize");
    const acc = await db.select().from(schema.termsAcceptances).where(eq(schema.termsAcceptances.orderId, o));
    expect(acc.at(-1)?.acceptanceStatement).toContain("has been sent to you");
  });

  it("switch off: the older way (a text only with order-text consent; else the address)", async () => {
    await holdOrder();
    await saveSetting("termsLinkFlowV2" as never, false as never);
    const xml = await call("terms-answer", { Digits: "1" });
    expect(h.texts).toHaveLength(0);
    expect(said(xml)).toContain(PROMPTS.terms_link_no_text.text);
    await saveSetting("termsLinkFlowV2" as never, true as never);
  });

  it("the Terms line with email or text message plays only with its switch on", async () => {
    await holdOrder();
    expect(said(await call("terms"))).not.toContain("by email or text message");
    await saveSetting("termsLineEmailOrText" as never, true as never);
    expect(said(await call("terms"))).toContain("To get the link by email or text message, press 1.");
    await saveSetting("termsLineEmailOrText" as never, false as never);
  });
});

describe("P11: the payment link email failed (Abraham, Dec 3, 2026, 9:15 PM; final words Dec 4, 12:00 AM)", () => {
  it("the selector starts on pay_now; the slot has the exact final words and is not waiting", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payEmailFailed).toBe("pay_now");
    expect(PROMPTS.email_failed_pay_now.text).toBe("We could not send you the link by email right now, but your order is saved and on hold for you. To pay now with our easy automated payment system, press 1.");
    expect((PROMPTS.email_failed_pay_now as { pending?: boolean }).pending).toBeUndefined();
  });
  it("email fails: the email line, never 'We could not send the text'; 1 starts the automated payment; held; Owner alerted", async () => {
    await saveSetting("solaPhonePayOn", true);
    await saveSetting("solaPhonePayOwnerOnly", true);
    await saveSetting("paymentTestNumbers", FROM);
    process.env.SOLA_PHONEPAY_PIN = "1234";
    const o = await pendingOrder("2027-05-03", "CAd3");
    h.session.data = { catLocal: "bad.address", catDomain: "gmail.com", emailFor: "pay", payOrder: o };
    const xml = await call("catalog-final-choice", { Digits: "1" });
    expect(said(xml)).toContain(PROMPTS.email_failed_pay_now.text);
    expect(said(xml)).not.toContain("We could not send the text");
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(order.status).toBe("ON_HOLD");
    expect(h.emails.some((e) => e.to === "owner@example.test" && /payment link could not be sent/.test(e.subject))).toBe(true);
    expect(redirect(await call("email-failed-pay", { Digits: "1" }, `o=${o}`))).toBe(`phonepay-go?o=${o}&n=1`);
  });
  it("a text-link failure still plays the text line (unchanged)", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toMatch(/sent === "taken"\) \{\n\s*sp\(vr, ctx, "link_failed"\)/);
  });
});

describe("key 8 / payment link for a number that replied STOP (Abraham, Dec 3, 2026, 11:49 PM ET)", () => {
  it("catalog by text: the opt-out line, then the catalog to the email on file with no question", async () => {
    await db.insert(schema.customers).values({ name: "", phone: FROM, email: "leah@gmail.com", smsOptOut: true } as never);
    h.session.data = { catPhone: FROM };
    const xml = await call("tx-confirm", { Digits: "1" }, "p=cat");
    expect(said(xml)).toContain(STOPPED);
    expect(redirect(xml)).toBe("catalog-send");
    expect(h.session.data).toMatchObject({ catLocal: "leah", catDomain: "gmail.com" });
    expect(h.texts).toHaveLength(0);
  });
  it("no email on file: the key 8 email steps, as before", async () => {
    await db.insert(schema.customers).values({ name: "", phone: FROM, smsOptOut: true } as never);
    h.session.data = { catPhone: FROM };
    expect(redirect(await call("tx-confirm", { Digits: "1" }, "p=cat"))).toBe("catalog-email?p=cat");
  });
});

describe("catalog email failed (Abraham, Dec 3, 2026, 10:39 PM ET)", () => {
  it("the line plays on live; 1 = the email steps from the start, 2 = the main menu, wrong key = the line again", async () => {
    expect(PROMPTS.catalog_email_failed.text).toBe("Sorry, we could not send you the catalog right now. To try again, press 1. To go back to the main menu, press 2.");
    process.env.VERCEL_ENV = "production";
    h.emailOk = false;
    h.session.data = { catLocal: "john", catDomain: "gmail.com" };
    const xml = await call("catalog-send");
    expect(said(xml)).not.toContain(PROMPTS.went_wrong.text);
    expect(redirect(xml)).toBe("catalog-email-failed");
    expect(said(await call("catalog-email-failed"))).toContain(PROMPTS.catalog_email_failed.text);
    expect(redirect(await call("catalog-email-failed-choice", { Digits: "1" }))).toBe("catalog-email?p=cat");
    expect(redirect(await call("catalog-email-failed-choice", { Digits: "2" }))).toBe("menu");
    const wrong = await call("catalog-email-failed-choice", { Digits: "7" });
    expect(said(wrong)).toBe(PROMPTS.not_valid.text);
    expect(redirect(wrong)).toBe("catalog-email-failed");
    delete process.env.VERCEL_ENV;
  });
});

describe("words: technical error, after-hours voicemail", () => {
  it("tech_error and vm_after_hours have Abraham's exact words", () => {
    expect(PROMPTS.tech_error.text).toBe("Our phone system is having a technical problem right now. Please call us back in a few minutes. We are sorry for the inconvenience, and we are working to make sure this does not happen again.");
    expect(PROMPTS.vm_after_hours.text).toBe("Our office is closed right now. Please leave your name, phone number, and your message after the tone, and we will call you back as soon as we open. To see our rentals anytime, send an email to info at hup up attractions dot com, with the word catalog in the subject. Thank you for calling Hup Up Attractions.");
  });
});

describe("P16 and Friday", () => {
  it("P16: one cut-off, the closing line 1 minute before candle lighting; the old 15-minute stop only if Admin picks both", async () => {
    const { cutoffMinutesBeforeCandles, paymentCutoffMinutesBeforeCandles } = await import("@/lib/closing-line");
    const st = { ...(SETTING_DEFAULTS as Record<string, unknown>) };
    expect(st.cutoffRules).toBe("one");
    expect(cutoffMinutesBeforeCandles(st as never)).toBe(1);
    expect(paymentCutoffMinutesBeforeCandles(st as never)).toBe(1);
    expect(paymentCutoffMinutesBeforeCandles({ ...st, cutoffRules: "both" } as never)).toBe(15);
  });
  it("no Friday-only line: fri_only stays waiting and nothing plays it", () => {
    expect((PROMPTS.fri_only as { pending?: boolean }).pending).toBe(true);
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).not.toContain('"fri_only"');
  });
});
