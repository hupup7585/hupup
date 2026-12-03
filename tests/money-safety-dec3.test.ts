import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Money safety test order (Abraham, Dec 3, 2026, 3:11 PM ET): the parts of the four high-risk money fixes (deep check
 * Dec 2) that the earlier tests did not show in exactly Abraham's words. Sola is simulated (a mock that never voids or
 * charges), the database is the in-memory test copy, no text or email leaves (both mocked). Every switch is tested at
 * its default (today) and On.
 */
const h = vi.hoisted(() => ({ emails: [] as { subject: string; text: string }[], calls: [] as string[], rows: [] as Record<string, string>[], slowMs: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { runUnmatchedPhoneChargeReport, unmatchedForAdmin } from "@/lib/unmatched-phone-charges";
import { CHECK_BUDGET_MS, matchCustomCharge } from "@/lib/sola-phonepay";
import { blockIfTooManyCalls, isPhonePayBlocked } from "@/lib/phonepay-watch";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
/** The Sola mock: reports only; a void, refund or sale command fails the test. Optionally slow (abortable). */
const fetcher = ((_u: string, init: { body: string; signal?: AbortSignal }) =>
  new Promise<Response>((resolve, reject) => {
    const cmd = JSON.parse(init.body).xCommand as string;
    h.calls.push(cmd);
    if (!/^Report:/.test(cmd)) return reject(new Error(`the Sola mock refuses ${cmd}: nothing but reports may be called`));
    const answer = () => new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : h.rows }));
    if (!h.slowMs) return resolve(answer());
    const t = setTimeout(() => resolve(answer()), h.slowMs);
    init.signal?.addEventListener("abort", () => (clearTimeout(t), reject(new Error("timeout"))));
  })) as unknown as typeof fetch;

beforeAll(() => {
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.PUBLIC_BASE_URL = "https://preview.example";
});

describe("item 1 (15-minute job): one unmatched phone-invoice sale", () => {
  it("Off (default, today): no Sola call, no email, nothing on Admin > Sola PhonePay", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).unmatchedPhoneChargeReport).toBe(false);
    h.rows = [{ xRefNum: "MS1", xAmount: "120.00", xEnteredDate: eastern(new Date(Date.now() - 5 * 60_000)), xInvoice: "8455550901", xMaskedCardNumber: "4xxxxxxxxxxx1111" }];
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: [] });
    expect(await unmatchedForAdmin({ fetcher })).toBeNull();
    expect(h.calls).toEqual([]);
    expect(h.emails).toEqual([]);
  });
  it("On: exactly one Owner email and one row on Admin > Sola PhonePay; the second run sends nothing; never voids", async () => {
    await saveSetting("unmatchedPhoneChargeReport" as never, true as never);
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: ["MS1"] });
    expect(h.emails).toHaveLength(1);
    const admin = await unmatchedForAdmin({ fetcher });
    expect(admin?.map((c) => c.ref)).toEqual(["MS1"]);
    expect(await runUnmatchedPhoneChargeReport({ fetcher })).toEqual({ emailed: [] });
    expect(h.emails).toHaveLength(1);
    expect(h.calls.every((c) => c.startsWith("Report:"))).toBe(true);
    await saveSetting("unmatchedPhoneChargeReport" as never, false as never);
  });
});

describe("item 4: the Owner's custom charge check with a slow Sola (20 seconds)", () => {
  it("the call step answers inside Twilio's 15 seconds (no application error); the later check records the charge", async () => {
    h.calls = [];
    h.emails = [];
    h.slowMs = 20_000;
    h.rows = [{ xRefNum: "MS4", xAmount: "75.00", xEnteredDate: eastern(new Date(Date.now() - 30_000)), xInvoice: "", xMaskedCardNumber: "4xxxxxxxxxxx4242" }];
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAms4", amountCents: 0, startedAt: new Date(Date.now() - 2 * 60_000), tryNumber: 1, kind: "custom" }).returning();
    let done!: (r: { found: boolean }) => void;
    const later = new Promise<{ found: boolean }>((r) => (done = r));
    const t0 = Date.now();
    const r = await matchCustomCharge(a.id, null, null, { fetcher, budgetMs: CHECK_BUDGET_MS, waitMs: 0, onLater: async (x) => done(x) });
    const took = Date.now() - t0;
    expect(took).toBeLessThan(15_000); // Twilio drops the call at 15 seconds
    expect(r).toMatchObject({ found: false, later: true });
    h.slowMs = 0; // Sola answers again
    expect((await later).found).toBe(true);
    const [row] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a.id));
    expect(row.solaRef).toBe("MS4");
    expect(h.calls.every((c) => c.startsWith("Report:"))).toBe(true); // never voided, never charged
  }, 60_000);
});

describe("item 6: declines-per-day block", () => {
  it("blocks at the set count (5 calls with card tries, default), not before; set to 2: blocks at 2", async () => {
    const phone = "+18455550961";
    for (let i = 0; i < 4; i++) await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: `CAms6-${i}`, amountCents: 5000, startedAt: new Date(Date.now() - (i + 1) * 60_000), tryNumber: 1, callerPhone: phone, result: "declined" });
    expect(await blockIfTooManyCalls(phone, "CAms6-new", 5, "test")).toBe(false); // 4 earlier calls: not yet
    await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: "CAms6-4", amountCents: 5000, startedAt: new Date(Date.now() - 30_000), tryNumber: 1, callerPhone: phone, result: "declined" });
    expect(await blockIfTooManyCalls(phone, "CAms6-new", 5, "test")).toBe(true); // the 5th: blocked
    expect(await isPhonePayBlocked(phone)).toBe(true);
    const other = "+18455550962";
    for (let i = 0; i < 2; i++) await db.insert(schema.phonepayAttempts).values({ orderId: null, callSid: `CAms6b-${i}`, amountCents: 5000, startedAt: new Date(Date.now() - 60_000), tryNumber: 1, callerPhone: other, result: "declined" });
    expect(await blockIfTooManyCalls(other, "CAms6b-new", 2, "test")).toBe(true);
  });
});

describe("Fix 4 (Abraham's OK, Dec 3): a 21-second Sola answer on a custom charge for an order", () => {
  it("the call step answers before Twilio's 15 seconds; the later check records the charge on that order, once", async () => {
    h.calls = [];
    h.slowMs = 21_000;
    const { paymentTiming } = await import("@/lib/payment-timing");
    const budgetMs = paymentTiming("payCheckBudgetMs"); // the same time budget the call uses
    expect(budgetMs).toBeLessThan(15_000);
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-08-10", pickupDate: "2027-08-11", subtotalCents: 7500, totalCents: 7500 }).returning();
    // the earlier test's call ended long ago (it is not "another caller paying" now)
    // the earlier tests' calls (item 4, the card-block callers) ended long ago: no other caller is paying now
    await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 3 * 3600_000), endedAt: new Date(Date.now() - 3 * 3600_000) });
    h.rows = [{ xRefNum: "MSF4", xAmount: "75.00", xEnteredDate: eastern(new Date(Date.now() - 20_000)), xInvoice: "", xMaskedCardNumber: "4xxxxxxxxxxx4242" }];
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAmsF4", amountCents: 0, startedAt: new Date(Date.now() - 60_000), tryNumber: 1, kind: "custom" }).returning();
    let done!: (r: { found: boolean; orderId?: number | null }) => void;
    const later = new Promise<{ found: boolean; orderId?: number | null }>((r) => (done = r));
    const t0 = Date.now();
    const r = await matchCustomCharge(a.id, null, o.id, { fetcher, budgetMs, waitMs: 0, onLater: async (x) => done(x) });
    expect(Date.now() - t0).toBeLessThan(15_000); // the call is answered: no application error
    expect(r).toMatchObject({ found: false, later: true });
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].paidCents).toBe(0); // not yet
    h.slowMs = 0;
    const x = await later;
    expect(x).toMatchObject({ found: true, orderId: o.id });
    const paid = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect((await paid()).paidCents).toBe(7500);
    expect((await paid()).solaRefNum).toBe("MSF4");
    // the same charge is never recorded twice: another check finds it already used
    const again = await matchCustomCharge(a.id, null, o.id, { fetcher, waitMs: 0 });
    expect(again.found).toBe(false);
    expect((await paid()).paidCents).toBe(7500);
    expect(h.calls.every((c) => c.startsWith("Report:"))).toBe(true); // never voided, never charged
  }, 90_000);
});
