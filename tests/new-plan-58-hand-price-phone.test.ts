import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan item 58 audit (Dec 2, 2026), phone path: a simulated call pays an order whose rentals were set by hand.
 * The phone line checks the card payment against the order's new total (never the items' usual price); once paid,
 * the price by hand can no longer be changed (Edit order or Refund instead). Nothing real is charged (Sola is faked).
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
import { eq } from "drizzle-orm";
import { setHandPrice } from "@/lib/hand-price";
import { saveSetting, clearSettingsCache } from "@/lib/settings";
import { taxOn } from "@/lib/pricing";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "k";
  Object.assign(process.env, { SOLA_PHONEPAY_PIN: "4321", TWILIO_PAY_SIP_DOMAIN: "pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "u", TWILIO_PAY_SIP_PASSWORD: "p", AUTH_SECRET: "test-secret-card-plan-0123456789" });
});

const nowEasternStr = nowEastern;
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

async function handPricedOrder(phone: string) {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone, email: "hand58@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", subtotalCents: 20000, deliveryFeeCents: 0, taxPercent: "8.125", taxCents: taxOn(20000, "8.125"), totalCents: 20000 + taxOn(20000, "8.125"), deliveryAddress: "12 Forest Road, Monroe, NY 10950", holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 } as never);
  await saveSetting("handPriceOn" as never, true as never);
  clearSettingsCache();
  await setHandPrice(o.id, 15000, "Regular customer, agreed price", { userId: null, name: "Abraham" });
  return order(o.id);
}

async function pay(orderId: number, amountCents: number, ref: string) {
  h.sola = [{ xRefNum: ref, xAmount: (amountCents / 100).toFixed(2), xEnteredDate: nowEasternStr() }];
  await call("phonepay-go", {}, `o=${orderId}&c=1`);
  const all = await db.select().from(schema.phonepayAttempts).orderBy(schema.phonepayAttempts.id);
  return redirect(await call("phonepay-done", {}, `o=${orderId}&a=${all.at(-1)!.id}`));
}

describe("item 58 on the phone line (simulated call)", () => {
  it("the card payment is checked against the new total; after it the hand price is locked", async () => {
    const o = await handPricedOrder("+18455550158");
    expect(o.subtotalCents).toBe(15000);
    expect(o.totalCents).toBe(15000 + taxOn(15000, "8.125"));
    expect(await pay(o.id, o.totalCents!, "HAND58")).toBe(`pay-approved?o=${o.id}`);
    const after = await order(o.id);
    expect(after.paidCents).toBe(o.totalCents);
    expect(after.subtotalCents).toBe(15000); // the hand price stayed through the payment
    await expect(setHandPrice(o.id, 9000, "Changed my mind", { userId: null, name: "Abraham" })).rejects.toThrow(/payment was made/);
    await expect(setHandPrice(o.id, null, "", { userId: null, name: "Abraham" })).rejects.toThrow(/payment was made/);
  });
});
