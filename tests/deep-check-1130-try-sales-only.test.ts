import { describe, expect, it, vi } from "vitest";

/* dc1130 proof: the phone card-try check (checkPhonePayTry -> classifyTry) never got V39-2's sale-only rule. A refund
   (Admin's refund sends no invoice, so it looks like a PhonePay charge) or a voided sale in the try's window is taken
   as the caller's payment (same amount) or "voided" as a wrong amount (cancelling the refund). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkPhonePayTry, pickWindowMatch } from "@/lib/sola-phonepay";
import { watchDecision } from "@/lib/phonepay-watch";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
function fakeSola(rows: Record<string, string>[]) {
  const voided: string[] = [];
  const fetcher = (async (_u: string, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string; xRefNum?: string };
    if (b.xCommand === "cc:void") return voided.push(String(b.xRefNum)), new Response(JSON.stringify({ xResult: "A" }));
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
  }) as unknown as typeof fetch;
  return { fetcher, voided };
}
async function attempt(callSid: string, cents: number) {
  const now = Date.now();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: cents, totalCents: cents, holdExpiresAt: new Date(now + 600_000) }).returning();
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid, tryNumber: 1, amountCents: cents, startedAt: new Date(now - 60_000) }).returning();
  return { o, a, now };
}

describe("Deep check Nov 30 W (V39-2 rest): phone card try counts only real sales", () => {
  it("a refund of the same amount (another customer's, from Admin) in the try's time is NOT the caller's payment", async () => {
    process.env.SOLA_API_KEY = "test";
    const { o, a, now } = await attempt("CAdc1", 25000);
    const sola = fakeSola([{ xRefNum: "REFUND-1", xAmount: "250.00", xEnteredDate: eastern(new Date(now - 30_000)), xCommand: "cc:refund" }]);
    const r = await checkPhonePayTry(o.id, a.id, 25000, { fetcher: sola.fetcher, waitMs: 0 });
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(0);
    expect(r.result).not.toBe("paid");
  });
  it("a refund of another amount in the try's time is never voided (that would cancel the refund)", async () => {
    process.env.SOLA_API_KEY = "test";
    const { o, a, now } = await attempt("CAdc2", 26000);
    const sola = fakeSola([{ xRefNum: "REFUND-2", xAmount: "80.00", xEnteredDate: eastern(new Date(now - 30_000)), xCommand: "cc:refund" }]);
    await checkPhonePayTry(o.id, a.id, 26000, { fetcher: sola.fetcher, waitMs: 0 });
    expect(sola.voided).toEqual([]);
  });
  it("a voided sale of the same amount is not the caller's payment", async () => {
    process.env.SOLA_API_KEY = "test";
    const { o, a, now } = await attempt("CAdc3", 27000);
    const sola = fakeSola([{ xRefNum: "VOIDED-3", xAmount: "270.00", xEnteredDate: eastern(new Date(now - 30_000)), xVoid: "1" }]);
    await checkPhonePayTry(o.id, a.id, 27000, { fetcher: sola.fetcher, waitMs: 0 });
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(0);
  });
  it("Owner custom charge (no amount): a refund in the window is not the match", () => {
    const now = new Date();
    const r = pickWindowMatch([{ refNum: "REFUND-4", amountCents: 5000, at: new Date(now.getTime() - 30_000), invoice: null, last4: null, cardType: null, approved: true, command: "cc:refund" }], { from: new Date(now.getTime() - 60_000), to: now });
    expect(r.match).toBeNull();
  });
  it("the watcher does not hang up the Sola call on a refund of the same amount", () => {
    const now = new Date();
    const d = watchDecision({ startedAt: new Date(now.getTime() - 60_000), endedAt: null, amountCents: 5000, result: null }, [{ refNum: "REFUND-5", amountCents: 5000, at: new Date(now.getTime() - 20_000), invoice: null, last4: null, cardType: null, approved: true, command: "cc:refund" }], now);
    expect(d).not.toBe("approved");
  });
});
