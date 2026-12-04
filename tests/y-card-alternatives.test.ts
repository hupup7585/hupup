import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham's decided Payments list, section C (card processing), items Y37 and Y38 (Dec 3, 2026). Both Owner only and
 * Off by default. Y37 voids money, so the void call is always mocked here: nothing reaches Sola.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], voids: [] as string[], voidOk: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));
vi.mock("@/lib/sola-phonepay", async (orig) => ({
  ...(await orig<typeof import("@/lib/sola-phonepay")>()),
  solaVoid: async (ref: string) => (h.voids.push(ref), h.voidOk ? { ok: true, error: null } : { ok: false, error: "declined" }),
  // Payments Q5 (Dec 3, 2026): the system's own voids go through autoSolaVoid (switch Off here = the void as before)
  autoSolaVoid: async (ref: string) => (h.voids.push(ref), h.voidOk ? { ok: true, error: null } : { ok: false, error: "declined" }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { eastern, pendingOrder, product } from "./helpers/payment-check2-common";
import { runHangupChecks, startHangupChecks, unfinishedTries } from "@/lib/hangup-checks";
import { payState, payStateOpts } from "@/lib/pay-label";

const rows: Record<string, string>[] = [];
const fetcher = (async (_u: string, init: { body: string }) => {
  const cmd = JSON.parse(init.body).xCommand;
  if (cmd === "cc:void" || cmd === "cc:voidrefund") throw new Error("a real void must never be called in this test");
  return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : rows }));
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  process.env.ADMIN_EMAIL = "owner@example.test";
  globalThis.fetch = fetcher;
});
afterEach(async () => {
  h.emails = [];
  h.voids = [];
  h.voidOk = true;
  rows.length = 0;
  await saveSetting("hangupAutoVoid" as never, false as never, null, "test");
});

const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const min = (n: number, from: Date) => new Date(from.getTime() + n * 60_000);
let n = 0;
/** A caller hung up on Sola's line; at 10 minutes the hold is released; someone books the item; at 60 the charge is found. */
async function releasedThenFound(taken: boolean) {
  n++;
  const sid = `CAy37${n}`;
  const hungUpAt = new Date(Date.now() - 1000);
  const o = await pendingOrder(`2027-10-${String(5 * n).padStart(2, "0")}`, sid);
  const from = `+1845556${String(3000 + n)}`;
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: min(-2, hungUpAt), tryNumber: 1, callerPhone: from }).returning();
  await startHangupChecks(await unfinishedTries(sid), hungUpAt);
  await runHangupChecks({ fetcher, now: min(5, hungUpAt) });
  await runHangupChecks({ fetcher, now: min(10, hungUpAt) });
  expect((await order(o)).status).toBe("CANCELLED");
  if (taken) {
    const pid = await product();
    const date = (await order(o)).eventDate;
    const probe = await reserveItem({ orderId: null, productId: pid, qty: 99, eventDate: date, channel: "POS", status: "CONFIRMED", holdExpiresAt: null });
    const free = !probe.ok && "free" in probe ? Number(probe.free) : 0;
    expect((await reserveItem({ orderId: null, productId: pid, qty: free, eventDate: date, channel: "POS", status: "CONFIRMED", holdExpiresAt: null })).ok).toBe(true);
  }
  const ref = `Y37REF${n}`;
  rows.push({ xRefNum: ref, xAmount: "150.00", xEnteredDate: eastern(min(-1, hungUpAt)), xInvoice: from.slice(2), xMaskedCardNumber: "4xxxxxxxxxxx4242", xCardType: "Visa" });
  await runHangupChecks({ fetcher, now: min(60, hungUpAt) });
  return { o, ref };
}
const voidLog = async (o: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "pay.hangup_auto_void"), eq(schema.auditLog.entityId, String(o))));

describe("Y37: auto-void a charge found on a released order (money, Owner only, Off)", () => {
  it("Off (default): today's rule, never voided: Needs attention, the Owner emailed", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).hangupAutoVoid).toBe(false);
    expect(configDef("hangupAutoVoid")).toMatchObject({ mode: "edit", group: "Payments", type: "bool" });
    const { o } = await releasedThenFound(true);
    expect((await order(o)).status).toBe("NEEDS_ATTENTION");
    expect(h.voids).toHaveLength(0);
    expect(await voidLog(o)).toHaveLength(0);
    expect(h.emails.find((e) => e.to === "owner@example.test")!.text).toContain("Nothing was refunded automatically");
  });
  it("On: the charge is voided (mocked), logged, and the Owner's email says so", async () => {
    await saveSetting("hangupAutoVoid" as never, true as never, null, "test");
    const { o, ref } = await releasedThenFound(true);
    expect(h.voids).toEqual([ref]);
    const log = await voidLog(o);
    expect(log).toHaveLength(1);
    expect(log[0].after).toMatchObject({ solaRef: ref, voided: true });
    expect(h.emails.find((e) => e.to === "owner@example.test")!.text).toContain("The charge was voided in Sola");
  });
  it("On, the void fails: logged as not voided, the Owner is told to void or refund it", async () => {
    await saveSetting("hangupAutoVoid" as never, true as never, null, "test");
    h.voidOk = false;
    const { o } = await releasedThenFound(true);
    expect((await voidLog(o))[0].after).toMatchObject({ voided: false });
    expect(h.emails.find((e) => e.to === "owner@example.test")!.text).toContain("could not be voided");
  });
  it("On: an order booked again is never voided", async () => {
    await saveSetting("hangupAutoVoid" as never, true as never, null, "test");
    const { o } = await releasedThenFound(false);
    expect((await order(o)).status).toBe("CONFIRMED");
    expect(h.voids).toHaveLength(0);
  });
});

describe("Y38: Card Approved counts as paid in the balance (display only, Owner only, Off)", () => {
  const approved = { totalCents: 20000, subtotalCents: 18000, paidCents: 0, paymentResult: "card_approved" };
  it("Off (default): as today", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.cardApprovedCountsPaid).toBe(false);
    expect(payStateOpts(d, "owner")).toEqual({ cardApprovedShowPaid: false, declinedZero: false });
    expect(payState(approved, payStateOpts(d, "owner"))).toMatchObject({ due: 20000, state: "Card approved · waiting for Sola" });
  });
  it("On: the Owner's screens count it as paid, nothing due; staff screens as today", () => {
    const on = { ...SETTING_DEFAULTS, cardApprovedCountsPaid: true } as Record<string, unknown>;
    expect(payState(approved, payStateOpts(on, "owner"))).toMatchObject({ paid: 20000, due: 0, state: "Paid (Card Approved)" });
    expect(payState(approved, payStateOpts(on, "secretary"))).toMatchObject({ due: 20000, state: "Card approved · waiting for Sola" });
    // other orders are not touched
    expect(payState({ ...approved, paymentResult: null }, payStateOpts(on, "owner")).state).toBe("Not paid");
  });
});
