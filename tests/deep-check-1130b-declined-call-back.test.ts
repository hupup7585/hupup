import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B35 (deep-check column, phone only, whole calls). Every card try declined: the caller
   hears "Please call us back later to complete your order" and the call ends. The order stayed Payment pending with its
   own payment hold, so the call back got no welcome back and the item was "not available on that day" (its own hold).
   Now the unpaid days go back to the cart, so hanging up releases them like any cart and the call back offers them.
   A try that could not be confirmed (a charge may have gone through) keeps Payment pending, as before. */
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
import { handleVoice } from "@/lib/ivr/flow";
import { ensureSession } from "@/lib/ivr/session";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const SOFT_HOP = ["1", "1", "1", null, "1"];
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PHONEPAY_PIN = "1234";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_PHONE = "+18457777585";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York: an ordinary open weekday
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
  // Sola's report: no charge on any try (declined)
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
    if (body.xCommand === "cc:void" || body.xCommand === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
    return new Response(JSON.stringify({ xResult: "S", xReportData: [] }));
  }) as unknown as typeof fetch);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.SOLA_PHONEPAY_PIN;
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
const tick = () => {
  vi.setSystemTime(new Date(Date.now() + 8000));
  process.env.HUP_CALENDAR_NOW = new Date().toISOString();
};

describe("B35: card tries all declined, then the call back", () => {
  it("whole calls: call 1 declined on every try; call 2 from the same number gets welcome back with the item", async () => {
    const from = "+18455529901";
    const one = await simulateCall({ sid: "CAb35a", from, keys: [...SOFT_HOP, "0128", "1", ...CHECKOUT, null, null, null, null, null, null], dial: () => ({ DialCallStatus: "completed" }), before: tick });
    expect(one.problems, transcript(one)).toEqual([]);
    expect(one.steps.flatMap((s) => s.said).join(" "), transcript(one)).toContain("call us back later to complete your order");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb35a"));
    expect([o.status, o.paidCents], transcript(one)).toEqual(["CANCELLED", 0]); // back to the cart, released at hang-up
    vi.setSystemTime(new Date(Date.now() + 60_000));
    const two = await simulateCall({ sid: "CAb35b", from, keys: ["1"], before: tick });
    expect(two.problems, transcript(two)).toEqual([]);
    const heard = two.steps.flatMap((s) => s.said).join(" ");
    expect(heard, transcript(two)).toContain("Welcome back");
    expect(heard, transcript(two)).toContain("Soft Hop");
  });

  it("a try on the order that could not be confirmed: Payment pending stays (a charge may have gone through)", async () => {
    const sid = "CAb35c";
    await ensureSession(sid, "+18455529902");
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-02-02", pickupDate: "2027-02-03", subtotalCents: 10000, totalCents: 10000, holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid }).returning();
    await db.update(schema.orders).set({ paymentGroupId: o.id }).where(eq(schema.orders.id, o.id));
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: sid, amountCents: 10000, result: "unclear", unclearRefs: "R1", startedAt: new Date(Date.now() - 60_000) });
    await handleVoice({ action: "phonepay-retry", query: new URLSearchParams(`o=${o.id}&n=9`), body: { CallSid: sid }, callSid: sid, from: "+18455529902" });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("PENDING_PAYMENT");
  });
});
