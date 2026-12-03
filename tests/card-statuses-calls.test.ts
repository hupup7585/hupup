import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET) on the phone, whole simulated calls (tests/helpers/call-driver.ts):
 * a card payment by phone (Sola PhonePay) found in Sola's records ends Order Confirmed; a try with no charge in Sola
 * shows Card Declined while the call is on, and nothing is paid. The caller hears exactly what they hear today.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cardStatusOf } from "@/lib/card-status-of";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

let n = 0;
const run = async (keys: (string | null)[]): Promise<CallResult> => {
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAcs${++n}`, from: `+184555${String(71000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  return r;
};
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");
const PAY = ["1", "1", "1", null, "1"];
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
/** Sola's report: this try's charge made just now (approved), or nothing. */
const sola = (approve: boolean) =>
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
    if (body.xCommand === "cc:void" || body.xCommand === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
    const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
    const rows = approve && a ? [{ xRefNum: `SOLA${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [];
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
  }) as unknown as typeof fetch);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PHONEPAY_PIN = "1234";
  process.env.SOLA_API_KEY = "test";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.SOLA_PHONEPAY_PIN;
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("card statuses on the phone (whole calls)", () => {
  it("found in Sola's records: Order Confirmed, paid; the caller hears the usual approved line", async () => {
    sola(true);
    const r = await run([...PAY, "0202", "1", ...CHECKOUT, null, null, null, null, null, null]);
    expect(r.problems, transcript(r)).toEqual([]);
    expect(heard(r)).toContain("Your payment was approved, and your booking is confirmed");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAcs${n}`));
    expect(o.paidCents).toBe(o.totalCents);
    expect(cardStatusOf(o), transcript(r)).toBe("ORDER_CONFIRMED");
  });

  it("no charge in Sola on any try: nothing paid, never confirmed; each try recorded as declined", async () => {
    sola(false);
    const r = await run([...PAY, "0203", "1", ...CHECKOUT, null, null, null, null, null, null]);
    expect(r.problems, transcript(r)).toEqual([]);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, `CAcs${n}`));
    expect(o.paidCents).toBe(0);
    expect(o.status).not.toBe("CONFIRMED");
    expect(o.paymentResult).toBe("declined");
    // while the call was on (the order still held) its status read Card Declined
    expect(cardStatusOf({ ...o, status: "PENDING_PAYMENT" })).toBe("CARD_DECLINED");
  });
});
