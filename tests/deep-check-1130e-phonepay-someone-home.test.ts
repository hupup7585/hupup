import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Item 28.1 (Abraham, Nov 29/30, 10:45 PM ET, approved): "Please make sure someone is home to receive it." at the end of
 * every booking confirmation text and email of a delivered order. Phone check (deep-check column): a card payment on the
 * phone line (Sola PhonePay, simulated call) sends the confirmation with it; a pickup order (no address) does not.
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
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "k";
  Object.assign(process.env, { SOLA_PHONEPAY_PIN: "4321", TWILIO_PAY_SIP_DOMAIN: "pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "u", TWILIO_PAY_SIP_PASSWORD: "p", AUTH_SECRET: "test-secret-card-plan-0123456789" });
});

async function payByPhone(address: string | null, phone: string, ref: string) {
  const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone, email: `${ref}@example.com` }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", subtotalCents: 20000, totalCents: 20000, deliveryAddress: address, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  h.sola = [{ xRefNum: ref, xAmount: "200.00", xEnteredDate: nowEastern() }];
  h.texts.length = 0;
  h.mails.length = 0;
  await call("phonepay-go", {}, `o=${o.id}&c=1`); // box 140 with no key: on to the card (the hold line, the payment line)
  const all = await db.select().from(schema.phonepayAttempts).orderBy(schema.phonepayAttempts.id);
  const x = await call("phonepay-done", {}, `o=${o.id}&a=${all.at(-1)!.id}`);
  expect(redirect(x)).toBe(`pay-approved?o=${o.id}`);
  return { text: h.texts.find((t) => t.to === phone)?.body ?? "", mail: h.mails.find((m) => m.to === `${ref}@example.com`)?.text ?? "" };
}

describe("item 28.1 on a phone card payment", () => {
  it("delivered order: the confirmation text and email end with the someone-home line", async () => {
    const { text, mail } = await payByPhone("12 Forest Road, Monroe, NY 10950", "+18455550191", "HOME1");
    expect(text).toBeTruthy();
    expect(text.trim().endsWith(DELIVERY_SOMEONE_HOME)).toBe(true);
    expect(mail.trim().endsWith(DELIVERY_SOMEONE_HOME)).toBe(true);
  });
  it("pickup order (no address): no someone-home line", async () => {
    const { text } = await payByPhone(null, "+18455550192", "HOME2");
    expect(text).toBeTruthy();
    expect(text).not.toContain(DELIVERY_SOMEONE_HOME);
  });
});
