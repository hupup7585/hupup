import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Books request B-20, phone (Dec 3, 2026): the phone card payment takes the deposit behind the Admin switch
 * "Phone Card Payment Takes the Deposit" (phoneDepositOn, Off by default = today). Simulated calls on an in-memory
 * database; Sola, Stripe and Twilio are stand-ins: nothing is dialed or charged.
 *  - Off: the whole amount, as today.
 *  - On, but the spoken deposit line not approved: the whole amount, nothing new said.
 *  - On, line approved, deposits active: the deposit is spoken and charged (simulated), the order is confirmed at the
 *    deposit with the balance due, and the approved after-payment lines follow.
 *  - Deposits off (switch on, line approved): the whole amount.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAdep", fromNumber: "+18457990925", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sola: [] as { xRefNum: string; xAmount: string; xEnteredDate: string; xInvoice?: string }[],
  prompts: {} as Record<string, unknown>,
  emails: [] as string[],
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({ ...h.prompts }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/sola-phonepay", async (orig) => {
  const real = await orig<typeof import("@/lib/sola-phonepay")>();
  const fake = (async (url: string) => {
    if (url.includes("gatewayjson")) return new Response(JSON.stringify({ xResult: "A" })); // a void (never reached here)
    return new Response(JSON.stringify({ xResult: "S", xReportData: h.sola }));
  }) as unknown as typeof fetch;
  return {
    ...real,
    endPayLeg: async () => undefined,
    endMainPayLeg: async () => undefined,
    checkPhonePayTry: (o: number, a: number, due: number, d: Record<string, unknown> = {}) => real.checkPhonePayTry(o, a, due, { ...d, fetcher: fake, waitMs: 0 }),
  };
});

process.env.STRIPE_PHONE_PAY_MODE = "owner_test";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { handlePayVoice } from "@/lib/stripe-pay-voice";
import { paySipUri } from "@/lib/phone-pay";
import { PROMPTS, promptWaiting } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { phoneChargeCents, phoneDepositLive } from "@/lib/phone-deposit";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAdep", ...body }, callSid: "CAdep", from: "+18457990925" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const sentAmount = (xml: string) => xml.match(/<Number sendDigits="w+4321#w+(\d+)#w+1">/)?.[1];
const nowEastern = () => new Date().toLocaleString("sv-SE", { timeZone: "America/New_York" });
const sipHeaders = (uri: string) => Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null, "test");
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const APPROVED = { pay_deposit_line: { approvedAt: "2026-12-03T12:00:00Z" } };
const DEPOSIT_LINE = /To confirm your booking, we will charge a deposit of/;

async function depositsOn() {
  await set("depositWords", "A deposit of {deposit} confirms your order. The rest, {balance}, is due by {date}.");
  await set("depositKind", "percent");
  await set("depositValue", "25");
  await set("depositBalanceDaysBefore", "3");
  await set("depositOn", "yes");
}
async function depositsOff() {
  await set("depositOn", "no");
  await set("depositWords", "");
}
let cust = 0;
async function newOrder(totalCents = 80000) {
  if (!cust) cust = (await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18457990925" }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cust, eventDate: "2027-01-10", pickupDate: "2027-01-11", subtotalCents: totalCents, totalCents, holdExpiresAt: new Date(Date.now() + 3_600_000) }).returning();
  await db.update(schema.orders).set({ paymentGroupId: o.id }).where(eq(schema.orders.id, o.id));
  return o.id;
}
/** One simulated card try: box 140, then the try, then Sola's (stand-in) charge of the amount sent, then the result. */
async function cardTry(o: number, chargeDollars?: string) {
  const box140 = await call("phonepay-go", {}, `o=${o}`);
  const go = await call("phonepay-go", {}, `o=${o}&c=1`);
  const [attempt] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.orderId, o));
  const amount = sentAmount(go);
  h.sola = [{ xRefNum: `REF${o}`, xAmount: chargeDollars ?? (Number(amount) / 100).toFixed(2), xEnteredDate: nowEastern(), xInvoice: "8457990925" }];
  const done = await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${attempt.id}`);
  return { box140, go, attempt, amount, done };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "k";
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.ADMIN_PHONE = "+18457777585";
  Object.assign(process.env, { SOLA_PHONEPAY_PIN: "4321", AUTH_SECRET: "test-secret-b20-phone-0123456789", TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" });
});
beforeEach(async () => {
  h.prompts = {};
  h.sola = [];
  h.session.data = {};
  await db.delete(schema.phonepayAttempts);
  await set("phoneDepositOn", false);
  await depositsOff();
});

describe("B-20 phone: the setting", () => {
  it("Off by default; the spoken deposit line is a draft (not played until approved)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneDepositOn).toBe(false);
    expect((PROMPTS as Record<string, { pending?: boolean; text: string }>).pay_deposit_line.pending).toBe(true);
    expect(promptWaiting({}, "pay_deposit_line" as never)).toBe(true);
    expect(promptWaiting(APPROVED as never, "pay_deposit_line" as never)).toBe(false);
    const text = (PROMPTS as Record<string, { text: string }>).pay_deposit_line.text;
    expect(text).not.toMatch(/\w'\w/); // no contractions
    expect(text).not.toMatch(/\b[A-Z]{2,}\b/); // no all caps
  });

  it("the amount: whole amount unless switch on, deposits active and the line approved", async () => {
    const group = { orders: [{ order: { id: 1, status: "PENDING_PAYMENT", eventDate: "2027-01-10", totalCents: 80000, subtotalCents: 80000, paidCents: 0 } }], due: 80000, paid: false };
    const st = { depositOn: "yes", depositWords: "approved words", depositKind: "percent", depositValue: "25", phoneDepositOn: true };
    expect(phoneChargeCents(group, st, APPROVED as never)).toBe(20000);
    expect(phoneChargeCents(group, { ...st, phoneDepositOn: false }, APPROVED as never)).toBe(80000);
    expect(phoneChargeCents(group, st, {})).toBe(80000);
    expect(phoneChargeCents(group, { ...st, depositOn: "no" }, APPROVED as never)).toBe(80000);
    expect(phoneChargeCents(group, { ...st, depositWords: "" }, APPROVED as never)).toBe(80000);
    expect(phoneDepositLive(st, APPROVED as never)).toBe(true);
  });
});

describe("B-20 phone: simulated calls (Sola PhonePay)", () => {
  it("Off (the default), deposits active: the whole amount, as today; paid in full", async () => {
    await depositsOn();
    h.prompts = APPROVED;
    const o = await newOrder();
    const t = await cardTry(o);
    expect(said(t.box140).join(" ")).not.toMatch(DEPOSIT_LINE);
    expect(t.amount).toBe("80000");
    expect(t.attempt.amountCents).toBe(80000);
    expect(redirect(t.done)).toBe(`pay-approved?o=${o}`);
    expect((await row(o)).paidCents).toBe(80000);
    expect((await row(o)).status).toBe("CONFIRMED");
  });

  it("On, deposits active, but the spoken deposit line not approved: the whole amount, nothing new said", async () => {
    await depositsOn();
    await set("phoneDepositOn", true);
    const o = await newOrder();
    const t = await cardTry(o);
    expect(said(t.box140)).toEqual(["If you would like to pay by credit or debit card, please stay on the line. To receive a payment link instead, press 0."]);
    expect(t.amount).toBe("80000");
    expect(t.attempt.amountCents).toBe(80000);
    expect((await row(o)).paidCents).toBe(80000);
  });

  it("On, line approved, deposits active: the deposit is spoken and charged; the order is confirmed at the deposit with the balance due", async () => {
    await depositsOn();
    await set("phoneDepositOn", true);
    h.prompts = APPROVED;
    const o = await newOrder();
    const t = await cardTry(o);
    // Jan 10, 2027, 3 days before: Thursday, January seventh
    expect(said(t.box140)[0]).toBe("To confirm your booking, we will charge a deposit of 200 dollars now. The remaining balance of 600 dollars is due by Thursday, January seventh.");
    expect(said(t.box140)[1]).toBe("If you would like to pay by credit or debit card, please stay on the line. To receive a payment link instead, press 0.");
    expect(t.amount).toBe("20000"); // the digits sent to Sola: the deposit, from the order (never the caller)
    expect(t.attempt.amountCents).toBe(20000);
    expect(redirect(t.done)).toBe(`pay-approved?o=${o}`);
    const after = await row(o);
    expect(after.status).toBe("CONFIRMED");
    expect(after.paidCents).toBe(20000);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.deposit_confirmed"));
    expect(log.find((l) => l.entityId === String(o))?.after).toMatchObject({ depositCents: 20000, paidCents: 20000, balanceCents: 60000, dueDate: "2027-01-07" });
    expect(h.emails.some((e) => /paid less than the total/i.test(e))).toBe(false);
    // the approved after-payment lines follow, as after a full payment
    h.session.data = { placedOrderId: o };
    const approved = await call("pay-approved", {}, `o=${o}`);
    expect(said(approved).join(" ")).toContain("Your payment was approved, and your booking is confirmed.");
    // a second card try is never started for a booking confirmed at the deposit
    expect(redirect(await call("phonepay-go", {}, `o=${o}&c=1`))).toBe("promo-consent");
  });

  it("deposits off (switch on, line approved): the whole amount", async () => {
    await set("phoneDepositOn", true);
    h.prompts = APPROVED;
    const o = await newOrder();
    const t = await cardTry(o);
    expect(said(t.box140).join(" ")).not.toMatch(DEPOSIT_LINE);
    expect(t.amount).toBe("80000");
    expect((await row(o)).paidCents).toBe(80000);
  });

  it("Off: an order confirmed at a deposit (paid another way) is not treated as paid by the phone, as today", async () => {
    await depositsOn();
    h.prompts = APPROVED;
    const o = await newOrder();
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 20000 }).where(eq(schema.orders.id, o));
    h.session.data = { placedOrderId: o };
    expect(redirect(await call("pay-approved", {}, `o=${o}`))).toBe("goodbye");
  });
});

describe("B-20 phone: the Stripe keypad backup", () => {
  const sub = (body: Record<string, string>) => handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: "CApay", ...body });
  it("charges the deposit only while live; otherwise the whole amount", async () => {
    await set("phoneCardProvider", "stripe");
    await depositsOn();
    const o = await newOrder(23247);
    expect(await sub(sipHeaders(paySipUri(o, "CAdep")))).toMatch(/chargeAmount="232.47"/); // switch Off
    await set("phoneDepositOn", true);
    expect(await sub(sipHeaders(paySipUri(o, "CAdep")))).toMatch(/chargeAmount="232.47"/); // line not approved
    h.prompts = APPROVED;
    expect(await sub(sipHeaders(paySipUri(o, "CAdep")))).toMatch(/chargeAmount="58.12"/); // 25% of 232.47, rounded
    const keypad = await call("pay-keypad", {}, `o=${o}`);
    expect(said(keypad)[0]).toMatch(/^To confirm your booking, we will charge a deposit of 58 dollars and 12 cents now\. The remaining balance of 174 dollars and 35 cents is due by Thursday, January seventh\.$/);
  });

  it("the Sola backup number charges the try's own amount (the deposit when started for it)", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    const backup = flow.slice(flow.indexOf("trying the backup number"), flow.indexOf("trying the backup number") + 900);
    expect(backup).toContain("amountCents: thisTry?.amountCents && thisTry.amountCents > 0 ? thisTry.amountCents : group.due");
  });
});
