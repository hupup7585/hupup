import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 4: the Owner's / Secretary's hotline custom charge check stays inside Twilio's
   15 seconds (a budget, like a customer's card try); a slow Sola is finished after the reply and the result reported.
   Sola is simulated (slow, then answering). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { matchCustomCharge } from "@/lib/sola-phonepay";

process.env.SOLA_API_KEY = "test";
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
let slow = true;
let ref = "CUST1";
const fetcher = ((_u: string, init: { body: string; signal?: AbortSignal }) =>
  new Promise<Response>((resolve, reject) => {
    if (slow) {
      const t = setTimeout(() => resolve(new Response(JSON.stringify({ xResult: "S", xReportData: [] }))), 8_000);
      init.signal?.addEventListener("abort", () => (clearTimeout(t), reject(new Error("timeout"))));
      return;
    }
    resolve(new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: ref, xAmount: "75.00", xEnteredDate: eastern(new Date(Date.now() - 30_000)), xInvoice: "", xMaskedCardNumber: "4xxxxxxxxxxx4242" }] })));
  })) as unknown as typeof fetch;

describe("custom charge check inside the call's time", () => {
  it("a slow Sola: the step answers within the budget; the check finishes after and reports it found", async () => {
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAcust1", amountCents: 0, startedAt: new Date(Date.now() - 2 * 60_000), tryNumber: 1, kind: "custom" }).returning();
    let done!: (r: { found: boolean }) => void;
    const later = new Promise<{ found: boolean }>((r) => (done = r));
    const t0 = Date.now();
    const r = await matchCustomCharge(a.id, null, null, { fetcher, budgetMs: 4_000, waitMs: 0, onLater: async (x) => done(x) });
    expect(Date.now() - t0).toBeLessThan(6_000);
    expect(r).toMatchObject({ found: false, later: true });
    slow = false;
    // the job started right away with the slow Sola; let the background check's first look fail, then Sola answers
    const x = await later;
    expect(x.found).toBe(true);
  }, 30_000);

  it("Sola answering: found inside the budget, recorded at once", async () => {
    slow = false;
    ref = "CUST2";
    // the first test's call ended long ago (it is not "another caller paying" now)
    await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000) }).where(eq(schema.phonepayAttempts.callSid, "CAcust1"));
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAcust2", amountCents: 0, startedAt: new Date(Date.now() - 2 * 60_000), tryNumber: 1, kind: "custom" }).returning();
    const r = await matchCustomCharge(a.id, null, null, { fetcher, budgetMs: 9_000, waitMs: 0 });
    expect(r.found).toBe(true);
    const [row] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a.id));
    expect(row.solaRef).toBe("CUST2");
  });
});
