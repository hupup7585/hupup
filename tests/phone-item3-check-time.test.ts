import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone Line item 3 / Hotline Deep Check B item 3 (Dec 1, 2026): the caller waits in silence while Sola is checked, and
 * Twilio drops the call after 15 seconds. With a Sola that never answers, the after-call check gives up in time ("could
 * not be checked", never a dropped call); a void never hangs; after a paid try, voiding earlier unclear charges never
 * holds the answer past about 12 seconds (the rest finishes after the reply). Real clock, a Sola that never answers.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { ANSWER_BUDGET_MS, CHECK_BUDGET_MS, VOID_TIMEOUT_MS, checkPhonePayTry, solaVoid } from "@/lib/sola-phonepay";

beforeAll(() => {
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.com";
});

/** A Sola that never answers (until the request is given up). */
const silentSola = (async (_u: string, init?: RequestInit) =>
  new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("The operation was aborted due to timeout"))))) as unknown as typeof fetch;

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });

describe("Phone Line item 3: the caller is never left past Twilio's 15 seconds", () => {
  it("Sola never answers: the after-call check gives up in under 10 seconds ('could not be checked')", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 10000, totalCents: 10000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAi3a", tryNumber: 1, amountCents: 10000, startedAt: new Date(Date.now() - 60_000) }).returning();
    const t0 = Date.now();
    const r = await checkPhonePayTry(o.id, a.id, 10000, { fetcher: silentSola });
    const took = Date.now() - t0;
    expect(r.result).toBe("check_failed");
    expect(took).toBeLessThan(10_000);
    expect(CHECK_BUDGET_MS).toBeLessThanOrEqual(10_000);
  }, 20_000);

  it("a Sola void with no answer gives up after about 5 seconds ('could NOT be voided', the Owner is emailed)", async () => {
    const t0 = Date.now();
    const v = await solaVoid("R1", silentSola, { SOLA_API_KEY: "test" });
    expect(v.ok).toBe(false);
    expect(Date.now() - t0).toBeLessThan(VOID_TIMEOUT_MS + 1_000);
  }, 15_000);

  it("a paid try: voiding an earlier unclear charge never holds the answer past about 12 seconds", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-06-03", pickupDate: "2027-06-04", subtotalCents: 12000, totalCents: 12000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    const now = Date.now();
    await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAi3b", tryNumber: 1, amountCents: 12000, startedAt: new Date(now - 5 * 60_000), endedAt: new Date(now - 4 * 60_000), result: "unclear", unclearRefs: "OLD1", callerPhone: "+18455550188" });
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAi3b", tryNumber: 2, amountCents: 12000, startedAt: new Date(now - 60_000), callerPhone: "+18455550188" }).returning();
    let reports = 0;
    // the payment check finds this try's charge at once; every later Sola call (the void-after-paid report, the void) hangs
    const f = (async (u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
      if (body.xCommand === "Report:Approved" && reports++ === 0)
        return new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "PAID2", xAmount: "120.00", xEnteredDate: eastern(new Date(now - 20_000)), xInvoice: "8455550188" }] }));
      return silentSola(u, init);
    }) as unknown as typeof fetch;
    const t0 = Date.now();
    const r = await checkPhonePayTry(o.id, a.id, 12000, { fetcher: f });
    expect(r.result).toBe("paid");
    expect(Date.now() - t0).toBeLessThan(ANSWER_BUDGET_MS + 1_000);
  }, 30_000);
});

describe("payment-path audit (Dec 1, 2026): hanging up an old Sola call never holds the caller's line", () => {
  it("Twilio slow: endMainPayLeg returns after about 3 seconds; the hang-up still goes on", async () => {
    const { setTwilioForTests } = await import("@/lib/twilio-client");
    const { END_LEG_WAIT_MS, endMainPayLeg } = await import("@/lib/sola-phonepay");
    let ended = false;
    setTwilioForTests({
      calls: () => ({
        fetch: () => new Promise((r) => setTimeout(() => r({ status: "in-progress" }), 4_000)),
        update: async () => ((ended = true), {}),
      }),
    });
    try {
      const t0 = Date.now();
      await endMainPayLeg("CAslow");
      expect(Date.now() - t0).toBeLessThan(END_LEG_WAIT_MS + 500);
      await new Promise((r) => setTimeout(r, 1_500));
      expect(ended).toBe(true); // finished after the reply
    } finally {
      setTwilioForTests(undefined);
    }
  }, 15_000);
});
