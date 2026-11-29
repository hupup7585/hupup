/* Hark's payment check (Nov 28, 2026): suspicions proven by simulated calls, fixed on claude/vibrant-johnson-ov64pd. */
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { watchDecision } from "@/lib/phonepay-watch";
import { caller, eastern, pendingOrder, redirect, solaRows } from "./helpers/payment-check2-common";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET = "test-secret";
});

async function run(name: string, sid: string, date: string, rows: (start: Date) => Record<string, string>[], opts: { failAfter?: number; solaSeen?: string | null } = {}) {
  const call = caller(sid, "+18455550111");
  const o = await pendingOrder(date, sid);
  const start = new Date(Date.now() - 90_000);
  const [att] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: start, tryNumber: 1, callerPhone: "+18455550111", solaSeen: opts.solaSeen === undefined ? "approved" : opts.solaSeen }).returning();
  const real = globalThis.fetch;
  const r = rows(start);
  // what the watcher saw (same report, its own window)
  const seen = watchDecision({ ...att, result: null, endedAt: null }, r.map((x) => ({ refNum: x.xRefNum, amountCents: Math.round(Number(x.xAmount) * 100), at: new Date(new Date(start).getTime() + Number(x._off) * 1000), invoice: x.xInvoice, last4: "1111", cardType: "Visa", approved: true })), new Date());
  globalThis.fetch = solaRows(r, opts);
  try {
    const next = redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${att.id}`));
    const [ord] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    const [a2] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, att.id));
    let after = "";
    if (next?.startsWith("phonepay-retry")) after = redirect(await call("phonepay-retry", {}, next.replace(/^phonepay-retry\?/, ""))) ?? "";
    console.log(name, { watcherWouldSay: seen, solaSeen: a2.solaSeen, next, thenGoesTo: after, attemptResult: a2.result, orderPaymentResult: ord.paymentResult, paidCents: ord.paidCents });
    return { next: next ?? "", after };
  } finally {
    globalThis.fetch = real;
  }
}

describe("suspicion 1: watcher saw 'approved', the payment check did not", () => {
  it("A: charge 45 s before the try's start (watcher counts it, classifyTry's 30 s window does not)", async () => {
    const r = await run("A", "CA_s1a", "2027-04-06", (start) => [{ xRefNum: "R45", xAmount: "150.00", xEnteredDate: eastern(new Date(start.getTime() - 45_000)), xInvoice: "8455550111", _off: "-45" }]);
    expect(r.next).toMatch(/^pay-unconfirmed\?/); // safe: card payment not confirmed (Abraham, Nov 29, 2026), never the automatic retry
  }, 30_000);
  it("B: watcher saw approved, Sola's report then shows nothing for the 3 looks (lag)", async () => {
    const r = await run("B", "CA_s1b", "2027-04-07", () => []);
    expect(r.next).toMatch(/^pay-unconfirmed\?/);
  }, 30_000);
  it("C: (no watcher result) first look empty, the next two looks fail: treated as a decline", async () => {
    const r = await run("C", "CA_s1c", "2027-04-08", () => [], { failAfter: 2, solaSeen: null });
    expect(r.next).toMatch(/^pay-unconfirmed\?/);
  }, 30_000);
});
