/* Hark's payment check (Nov 28, 2026): suspicions proven by simulated calls, fixed on claude/vibrant-johnson-ov64pd. */
import { beforeAll, describe, expect, it, vi } from "vitest";
const sms: { to: string; event?: string }[] = [];
const mails: string[] = [];
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async (to: string, _m: string, o?: { event?: string }) => (sms.push({ to, event: o?.event }), { sent: true }), sendEmail: async (_t: string, s: string) => (mails.push(s), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { checkPhonePayTry } from "@/lib/sola-phonepay";
import { spokenDate } from "@/lib/ivr/flow";
import { caller, eastern, pendingOrder, redirect } from "./helpers/payment-check2-common";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET = "test-secret";
  process.env.ADMIN_EMAIL = "owner@example.com";
});

describe("suspicion 2: overpaid counted as new", () => {
  it("a link payment lands while the phone try is checked: the customer gets a second 'paid' text", async () => {
    const [cust] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550122" }).returning();
    const o = await pendingOrder("2027-05-04", "CA_s2", 15000, cust.id);
    const [att] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: "CA_s2", amountCents: 15000, startedAt: new Date(Date.now() - 60_000), tryNumber: 1, callerPhone: "+18455550122" }).returning();
    let first = true;
    const fetcher = (async () => {
      if (first) { first = false; await markPaid(o, 15000, "sola", "LINK1"); } // website link webhook (its own notice is the webhook's job)
      return new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "PH1", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 20_000)), xInvoice: "8455550122" }] }));
    }) as unknown as typeof fetch;
    sms.length = 0; mails.length = 0;
    const r = await checkPhonePayTry(o, att.id, 15000, { fetcher, waitMs: 0 });
    const paidTexts = sms.filter((s) => s.event === "payment_confirmation");
    console.log("S2", { result: r.result, customerPaidTexts: paidTexts.length, ownerMails: mails });
    expect(paidTexts.length).toBe(0);
  });
});

describe("suspicion 4: link paid while the caller is on Sola's line", () => {
  it("phonepay-done says approved and never checks/records/emails the phone charge", async () => {
    const call = caller("CA_s4", "+18455550144");
    const o = await pendingOrder("2027-07-06", "CA_s4", 15000);
    const [att] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: "CA_s4", amountCents: 15000, startedAt: new Date(Date.now() - 60_000), tryNumber: 1, callerPhone: "+18455550144", solaSeen: "approved" }).returning();
    await markPaid(o, 15000, "sola", "LINK4"); // the pay link (texted earlier) is paid during the try
    let solaLooks = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async () => (solaLooks++, new Response(JSON.stringify({ xResult: "S", xReportData: [{ xRefNum: "PH4", xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 20_000)), xInvoice: "8455550144" }] })))) as unknown as typeof fetch;
    mails.length = 0;
    try {
      const next = redirect(await call("phonepay-done", { DialCallStatus: "completed" }, `o=${o}&a=${att.id}`));
      const [a2] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, att.id));
      console.log("S4", { next, solaLooks, attemptResult: a2.result, attemptEnded: a2.endedAt, ownerMails: mails });
      expect(a2.result).not.toBeNull(); // the second (phone) charge should be checked and the Owner told to refund it
    } finally {
      globalThis.fetch = real;
    }
  });
});
