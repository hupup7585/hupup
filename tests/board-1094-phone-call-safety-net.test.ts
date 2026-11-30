import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Order 1094 safety net on the phone path (Admin column, Nov 29, 2026): a whole simulated booking call ends with the
 * payment link by text; the caller pays on Sola's card page but Sola's notice never reaches us. When the link's hold
 * runs out, the release first reads Sola's own report: the approved sale for the order's invoice is recorded (Paid,
 * the paid text) instead of the booking being released. A second call that is never paid is released as before.
 * Same call as board-dc2-ocean-two-day-call (balloon two days, ocean balls, checkout, link).
 */
const h = vi.hoisted(() => ({ texts: [] as string[], rows: [] as Record<string, string>[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async (_t: string, b: string) => (h.texts.push(b), { sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { invoiceFor } from "@/lib/sola";
import { releaseExpired } from "@/lib/orders";

const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

const call = (sid: string, from: string, date: string) =>
  simulateCall({
    sid,
    from,
    keys: ["1", "1", "1", null, "1", date, "2", "9", "1", "0", ...CHECKOUT, "1", "1", null, null],
    before: () => {
      vi.setSystemTime(new Date(Date.now() + 8000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
    },
  });
const order = async (sid: string) => (await db.select().from(schema.orders).where(eq(schema.orders.callSid, sid)))[0];

describe("order 1094 safety net: a phone booking paid on Sola whose notice never came", () => {
  it("the hold runs out: the approved sale in Sola's report is recorded instead of releasing; an unpaid call is released", async () => {
    const paid = await call("CA1094paid", "+18455580101", "0119");
    expect(paid.problems, transcript(paid)).toEqual([]);
    expect(paid.steps.flatMap((s) => s.said).join(" ")).toContain("We just sent you your payment link");
    const unpaid = await call("CA1094unpaid", "+18455580102", "0126");
    expect(unpaid.problems, transcript(unpaid)).toEqual([]);
    const a = await order("CA1094paid");
    const b = await order("CA1094unpaid");
    expect([a.status, b.status]).toEqual(["PENDING_PAYMENT", "PENDING_PAYMENT"]);
    // the caller paid the link on Sola (approved), but no notice reached /api/sola/webhook
    h.rows = [{ xRefNum: "11228119401", xAmount: (a.totalCents! / 100).toFixed(2), xEnteredDate: "2027-01-12 12:05:00", xInvoice: invoiceFor(a.id), xMaskedCardNumber: "4xxxxxxxxxxx4242", xResponseResult: "Approved" }];
    process.env.SOLA_API_KEY = "test-key";
    let reads = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("cardknox.com/reportjson")) throw new Error(`unexpected fetch ${url}`);
      reads++;
      return new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } });
    });
    // past both holds
    vi.setSystemTime(new Date(Math.max(a.holdExpiresAt!.getTime(), b.holdExpiresAt!.getTime()) + 60_000));
    h.texts.length = 0;
    await releaseExpired();
    vi.unstubAllGlobals();
    expect(reads).toBe(1);
    const a2 = await order("CA1094paid");
    expect([a2.status, a2.paidCents, a2.paymentMethod, a2.solaRefNum]).toEqual(["CONFIRMED", a.totalCents, "sola", "11228119401"]);
    expect(h.texts.some((t) => t.includes(`#${1000 + a.id}`))).toBe(true); // the usual paid text
    expect((await order("CA1094unpaid")).status).toBe("CANCELLED");
    // a later run, or Sola's notice arriving after all: never counted twice
    process.env.SOLA_API_KEY = "test-key";
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } }));
    await releaseExpired();
    vi.unstubAllGlobals();
    delete process.env.SOLA_API_KEY;
    expect((await order("CA1094paid")).paidCents).toBe(a.totalCents);
  });
});
