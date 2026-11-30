import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 W1 (V39-2 rest), simulated calls: the caller comes back from Sola PhonePay (phonepay-done) while
   Sola's report also holds a refund (Admin's refunds carry no invoice, like PhonePay charges) or a voided sale in the
   try's time. Only a card sale that still stands is the caller's payment; a refund is never voided. */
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

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 2, active: true }).returning())[0].id;
});
afterEach(() => vi.unstubAllGlobals());

function sola(charges: { ref: string; cents: number; at: Date; command?: string; void?: boolean }[]) {
  const voided: string[] = [];
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string; xRefNum?: string };
    if (body.xCommand === "cc:void") {
      voided.push(String(body.xRefNum));
      return new Response(JSON.stringify({ xResult: "A" }));
    }
    return new Response(JSON.stringify({ xResult: "S", xReportData: charges.filter((c) => !voided.includes(c.ref)).map((c) => ({ xRefNum: c.ref, xAmount: (c.cents / 100).toFixed(2), xEnteredDate: eastern(c.at), ...(c.command ? { xCommand: c.command } : {}), ...(c.void ? { xVoid: "1" } : {}) })) }));
  }) as unknown as typeof fetch);
  return voided;
}

async function payingCaller(sid: string, date: string, cents: number) {
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: date, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: cents }).where(eq(schema.orders.id, r.orderId));
  return r.orderId;
}
const call = (sid: string, action: string, q: string) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, DialCallStatus: "completed" }, callSid: sid, from: "+18455550194" });

describe("Deep check Nov 30 W1: phone card try with a refund or voided sale in its time, simulated calls", () => {
  it("only a refund of the order total in the try's time: not paid, never the after-payment lines", async () => {
    const sid = "CAw1call1";
    const o = await payingCaller(sid, "2027-05-04", 17841);
    const now = Date.now();
    const [a1] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, tryNumber: 1, amountCents: 17841, startedAt: new Date(now - 60_000) }).returning();
    const voided = sola([{ ref: "RF-1", cents: 17841, at: new Date(now - 20_000), command: "cc:refund" }]);
    expect(redirect(await call(sid, "phonepay-done", `o=${o}&a=${a1.id}`))).not.toBe(`pay-approved?o=${o}`);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.paidCents).toBe(0);
    expect(row.status).not.toBe("CONFIRMED");
    expect(voided).toEqual([]);
  }, 30_000);

  it("the caller's real sale plus another customer's refund and a voided sale: paid once with the sale, nothing voided", async () => {
    const sid = "CAw1call2";
    const o = await payingCaller(sid, "2027-05-11", 17941);
    const now = Date.now();
    const [a1] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, tryNumber: 1, amountCents: 17941, startedAt: new Date(now - 60_000) }).returning();
    const voided = sola([
      { ref: "RF-2", cents: 5000, at: new Date(now - 40_000), command: "cc:refund" },
      { ref: "VD-2", cents: 17941, at: new Date(now - 35_000), void: true },
      { ref: "SALE-2", cents: 17941, at: new Date(now - 20_000) },
    ]);
    expect(redirect(await call(sid, "phonepay-done", `o=${o}&a=${a1.id}`))).toBe(`pay-approved?o=${o}`);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.paidCents).toBe(17941);
    expect(row.solaRefNum).toBe("SALE-2");
    expect(voided).toEqual([]);
  }, 30_000);
});
