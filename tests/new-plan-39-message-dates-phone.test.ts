import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan item 39 audit (Dec 2, 2026), phone path: a simulated call asks for the payment link by text (key 1, the
 * calling number). The dates in that text follow Messages and Triggers > Dates: English only by default (as always),
 * English and Hebrew when the Owner picks it for "Payment link text after a phone booking". Nothing is charged.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApay", fromNumber: "+18457990925", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sola: [] as { xRefNum: string; xAmount: string; xEnteredDate: string; xInvoice?: string }[],
  voided: [] as string[],
  emails: [] as string[],
  texts: [] as { to: string; body: string }[],
  mails: [] as { to: string; text: string }[],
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string) => (h.texts.push({ to, body }), { sent: true }),
  // Nov 30, 12:56 PM: the key facts (ending with the someone-home line) are the email's summary card, after the sentence
  sendEmail: async (to: string, subject: string, text: string, _a?: unknown, o?: { card?: { text: string } | null }) => (h.emails.push(subject), h.mails.push({ to, text: o?.card ? `${text}\n\n${o.card.text}` : text }), { sent: true }),
}));
vi.mock("@/lib/sola-phonepay", async (orig) => {
  const real = await orig<typeof import("@/lib/sola-phonepay")>();
  const fake = (async (url: string, init?: RequestInit) => {
    if (url.includes("gatewayjson")) {
      h.voided.push(JSON.parse(String(init?.body)).xRefNum);
      return new Response(JSON.stringify({ xResult: "A" }));
    }
    return new Response(JSON.stringify({ xResult: "S", xReportData: h.sola }));
  }) as unknown as typeof fetch;
  return {
    ...real,
    endPayLeg: async () => undefined,
    endMainPayLeg: async () => undefined,
    checkPhonePayTry: (o: number, a: number, due: number) => real.checkPhonePayTry(o, a, due, { fetcher: fake, waitMs: 0 }),
  };
});

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CApay", ...body }, callSid: "CApay", from: "+18457990925" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const nowEastern = () => new Date().toLocaleString("sv-SE", { timeZone: "America/New_York" });
import { saveSetting, clearSettingsCache } from "@/lib/settings";
import { messageDate } from "@/lib/dual-date";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "k";
  Object.assign(process.env, { SOLA_PHONEPAY_PIN: "4321", TWILIO_PAY_SIP_DOMAIN: "pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "u", TWILIO_PAY_SIP_PASSWORD: "p", AUTH_SECRET: "test-secret-card-plan-0123456789" });
});

async function linkText(datesSetting: string, phone: string) {
  await saveSetting("messageDates" as never, datesSetting as never);
  clearSettingsCache();
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons " + phone.slice(-3), ivrDigit: Number(phone.slice(-1)), sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", subtotalCents: 20000, totalCents: 20000, deliveryAddress: "12 Forest Road, Monroe, NY 10950", holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 } as never);
  h.session.data = { smsConsent: "yes", phone };
  h.texts.length = 0;
  await handleVoice({ action: "tx-which-choice", query: new URLSearchParams(`p=pay&o=${o.id}`), body: { CallSid: "CApay", Digits: "1" }, callSid: "CApay", from: phone });
  return h.texts.find((t) => t.to === phone)?.body ?? "";
}

describe("item 39 on the phone line (simulated call): the payment link text's dates", () => {
  it("English only by default, as always", async () => {
    const text = await linkText("", "+18455550139");
    expect(text).toContain(messageDate("2026-12-08", false));
    expect(text).not.toContain(messageDate("2026-12-08", true));
  });
  it("English and Hebrew when the Owner picks it for this message; another message's choice does not change it", async () => {
    expect(await linkText(JSON.stringify({ paid_summary: "both" }), "+18455550140")).not.toContain(messageDate("2026-12-08", true));
    const text = await linkText(JSON.stringify({ phone_pay_link: "both" }), "+18455550141");
    expect(text).toContain(messageDate("2026-12-08", true));
    expect(text).toContain(messageDate("2026-12-09", true));
  });
});
