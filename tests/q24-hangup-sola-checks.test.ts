import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Q24 (Hark for Abraham, Dec 2, 2026, 12:00 AM ET): a phone caller hung up in the middle of a Sola PhonePay payment.
 * Sola is checked 5 minutes after the hang-up (paid = paid), again at 10 (not paid = the hold is released), and once more
 * at 60 (a charge found on a released order rebooks the same order if still free; the Owner is emailed either way; never
 * refunded, never a customer message). Sola's report is simulated.
 */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string }[], emails: [] as { to: string; subject: string; text: string }[] }));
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
  sendSms: async (to: string, body: string) => (h.sms.push({ to, body }), { sent: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber, reserveItem } from "@/lib/orders";
import { eastern, pendingOrder, product } from "./helpers/payment-check2-common";
import { hangupTimes, pendingHangupChecks, runHangupChecks, startHangupChecks, unfinishedTries } from "@/lib/hangup-checks";

const FROM = "+18455550199";
let rows: Record<string, string>[] = [];
let down = false;
const fetcher = (async (_u: string, init: { body: string }) => {
  if (down) throw new Error("Sola down");
  const cmd = JSON.parse(init.body).xCommand;
  if (cmd === "cc:void" || cmd === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : rows }));
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  process.env.ADMIN_EMAIL = "owner@example.test";
  globalThis.fetch = fetcher;
});
afterEach(() => {
  h.sms = [];
  h.emails = [];
  rows = [];
  down = false;
});

const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const min = (n: number, from: Date) => new Date(from.getTime() + n * 60_000);
let n = 0;
/** A caller on Sola's line for order o; the call to Sola never came back (they hung up). */
async function hungUp() {
  n++;
  const sid = `CAq24${n}`;
  const hungUpAt = new Date(Date.now() - 1000);
  const o = await pendingOrder(`2027-08-${String(n + 1).padStart(2, "0")}`, sid);
  await db.update(schema.customers).set({ email: `cust${n}@example.test` }).where(eq(schema.customers.id, (await order(o)).customerId!)).catch(() => undefined);
  const from = `+1845555${String(3000 + n)}`; // each caller their own phone, so one caller's charge is never another's
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: min(-2, hungUpAt), tryNumber: 1, callerPhone: from }).returning();
  const tries = await unfinishedTries(sid);
  expect(tries).toEqual([a.id]);
  expect(await startHangupChecks(tries, hungUpAt)).toBe(1);
  return { o, a: a.id, hungUpAt, charge: (ref: string) => (rows = [{ xRefNum: ref, xAmount: "150.00", xEnteredDate: eastern(min(-1, hungUpAt)), xInvoice: from.slice(2), xMaskedCardNumber: "4xxxxxxxxxxx4242", xCardType: "Visa" }]) };
}
const step = async (a: number, now: Date) => (await runHangupChecks({ fetcher, now })).find((x) => x.attemptId === a)?.step;

describe("Q24: Sola checks after a caller hung up during a phone card payment", () => {
  it("times default to 5, 10 and 60 minutes and are in Admin (group Payments)", async () => {
    expect(await hangupTimes()).toEqual({ first: 5, second: 10, backup: 60 });
    const { configDef } = await import("@/lib/config-registry");
    for (const k of ["phoneHangupCheck1Minutes", "phoneHangupCheck2Minutes", "phoneHangupBackupMinutes"]) expect(configDef(k)).toMatchObject({ mode: "edit", group: "Payments", type: "int" });
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("phoneHangupCheck1Minutes" as never, "3" as never);
    expect((await hangupTimes()).first).toBe(3);
    await saveSetting("phoneHangupCheck1Minutes" as never, "5" as never);
  });

  it("the order stays held until the second check; nothing runs before the first check's time", async () => {
    const { o, a, hungUpAt } = await hungUp();
    expect((await order(o)).holdExpiresAt!.getTime()).toBeGreaterThanOrEqual(min(10, hungUpAt).getTime());
    expect(await step(a, min(4, hungUpAt))).toBeUndefined();
    expect((await pendingHangupChecks()).some((r) => r.attemptId === a)).toBe(true);
  });

  it("step 1: paid at 5 minutes = the order is paid (normal confirmation), no more checks", async () => {
    const { o, a, hungUpAt, charge } = await hungUp();
    charge("Q24PAID5");
    expect(await step(a, min(5, hungUpAt))).toBe("paid at first check");
    const row = await order(o);
    expect([row.status, row.paidCents, row.solaRefNum]).toEqual(["CONFIRMED", 15000, "Q24PAID5"]);
    expect((await pendingHangupChecks()).some((r) => r.attemptId === a)).toBe(false);
  });

  it("step 2: nothing at 5 (Sola down), paid at 10 = paid", async () => {
    const { o, a, hungUpAt, charge } = await hungUp();
    down = true;
    expect(await step(a, min(5, hungUpAt))).toBe("not paid at first check");
    down = false;
    expect(await step(a, min(9, hungUpAt))).toBeUndefined(); // not yet
    charge("Q24PAID10");
    expect(await step(a, min(10, hungUpAt))).toBe("paid at second check");
    expect((await order(o)).status).toBe("CONFIRMED");
  });

  it("step 2: still nothing at 10 = the hold is released (items back in stock); step 3: nothing at 60 = stop", async () => {
    const { o, a, hungUpAt } = await hungUp();
    expect(await step(a, min(5, hungUpAt))).toBe("not paid at first check");
    expect(await step(a, min(10, hungUpAt))).toBe("released at second check");
    expect((await order(o)).status).toBe("CANCELLED");
    expect(await step(a, min(60, hungUpAt))).toBe("not paid at backup check: stopped");
    expect((await pendingHangupChecks()).some((r) => r.attemptId === a)).toBe(false);
    expect(await step(a, min(200, hungUpAt))).toBeUndefined(); // never checked again
    expect(h.emails).toHaveLength(0);
  });

  it("step 4: the 1-hour check finds the charge on a released order still free: rebooked (same items, price), Owner emailed, no customer message", async () => {
    const { o, a, hungUpAt, charge } = await hungUp();
    const before = await order(o);
    await step(a, min(5, hungUpAt));
    await step(a, min(10, hungUpAt));
    expect((await order(o)).status).toBe("CANCELLED");
    charge("Q24LATE60");
    expect(await step(a, min(60, hungUpAt))).toBe("paid at backup check");
    const row = await order(o);
    expect([row.status, row.paidCents, row.totalCents, row.eventDate]).toEqual(["CONFIRMED", 15000, before.totalCents, before.eventDate]);
    const mail = h.emails.filter((e) => e.to === "owner@example.test");
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toBe(`Late phone payment found: order #${orderNumber(o)} rebooked`);
    expect(mail[0].text).toContain("Result: rebooked");
    expect(mail[0].text).toContain("Sola reference Q24LATE60");
    expect(h.emails.filter((e) => e.to !== "owner@example.test")).toHaveLength(0); // nothing to the customer
    expect(h.sms).toHaveLength(0);
    // no double charge: a second look finds the same reference already counted
    expect((await order(o)).paidCents).toBe(15000);
  });

  it("step 4: the charge is found but an item was booked by someone else meanwhile: Needs attention, Owner emailed 'not available, needs your care or refund', never refunded", async () => {
    const { o, a, hungUpAt, charge } = await hungUp();
    await step(a, min(5, hungUpAt));
    await step(a, min(10, hungUpAt));
    // someone books every unit of the item on that day
    const pid = await product();
    const date = (await order(o)).eventDate;
    const probe = await reserveItem({ orderId: null, productId: pid, qty: 99, eventDate: date, channel: "POS", status: "CONFIRMED", holdExpiresAt: null });
    const free = !probe.ok && "free" in probe ? Number(probe.free) : 0;
    expect(free).toBeGreaterThan(0);
    const r = await reserveItem({ orderId: null, productId: pid, qty: free, eventDate: date, channel: "POS", status: "CONFIRMED", holdExpiresAt: null });
    expect(r.ok).toBe(true);
    charge("Q24LATE61");
    expect(await step(a, min(60, hungUpAt))).toBe("paid at backup check");
    const row = await order(o);
    expect(row.status).toBe("NEEDS_ATTENTION");
    expect(row.paidCents).toBe(15000);
    expect(row.refundedCents).toBe(0);
    expect((await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, o)))).toHaveLength(0);
    const mail = h.emails.find((e) => e.to === "owner@example.test" && e.subject.includes(`#${orderNumber(o)}`))!;
    expect(mail.subject).toBe(`Late phone payment found: order #${orderNumber(o)} not available, needs your care or refund`);
  });

  it("only orders with an unfinished phone payment are checked (a finished try, or a paid order, is not)", async () => {
    n++;
    const sid = `CAq24done${n}`;
    const o = await pendingOrder(`2027-09-${String(n).padStart(2, "0")}`, sid);
    await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, tryNumber: 1, callerPhone: FROM, result: "paid", endedAt: new Date() });
    // Payments deep check Dec 2 item 1: a declined try is looked at once only when it ended in the last 15 minutes
    await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, tryNumber: 2, callerPhone: FROM, result: "declined", endedAt: new Date(Date.now() - 20 * 60_000) });
    expect(await unfinishedTries(sid)).toEqual([]);
  });

  it("free triggers: the call's end starts the checks; the free 5-minute Cloudflare timer and any use of the site run them when due", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toMatch(/unfinishedTries\(callSid\)[\s\S]{0,300}checkOpenPhoneTries\(\{ callSid \}\)[\s\S]{0,200}startHangupChecks\(unfinished\)/);
    const cron = readFileSync("src/app/api/cron/frequent/route.ts", "utf8");
    expect(cron).toContain('wakeDue("phone-hangup-checks")');
    expect(readFileSync("src/lib/cron-schedule.ts", "utf8")).toContain("runHangupChecks()");
  });
});

describe("Payments deep check Dec 2 item 1: a try recorded declined that Sola approved a few seconds later", () => {
  it("back in the cart (On hold) after the decline: one Sola look after the hang-up finds the charge and records it", async () => {
    n++;
    const sid = `CAdc1${n}`;
    const hungUpAt = new Date(Date.now() - 1000);
    const o = await pendingOrder(`2027-09-${String(n).padStart(2, "0")}`, sid);
    await db.update(schema.orders).set({ status: "HOLD" }).where(eq(schema.orders.id, o)); // declinedBackToCart
    const from = `+1845555${String(5000 + n)}`;
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: min(-3, hungUpAt), endedAt: min(-1, hungUpAt), tryNumber: 1, callerPhone: from, result: "declined" }).returning();
    expect(await unfinishedTries(sid)).toEqual([a.id]);
    expect(await startHangupChecks([a.id], hungUpAt)).toBe(1);
    rows = [{ xRefNum: "DC1LATE", xAmount: "150.00", xEnteredDate: eastern(min(-2, hungUpAt)), xInvoice: from.slice(2), xMaskedCardNumber: "4xxxxxxxxxxx4242", xCardType: "Visa" }];
    expect(await step(a.id, min(5, hungUpAt))).toBe("declined try found paid");
    const row = await order(o);
    expect(row.paidCents).toBe(15000);
    expect(row.solaRefNum).toBe("DC1LATE");
    expect((await pendingHangupChecks()).some((r) => r.attemptId === a.id)).toBe(false); // one look only
  });

  it("nothing in Sola: one look, nothing released, no more checks; an old declined try (over 15 minutes) is not checked", async () => {
    n++;
    const sid = `CAdc1${n}`;
    const hungUpAt = new Date(Date.now() - 1000);
    const o = await pendingOrder(`2027-09-${String(n).padStart(2, "0")}`, sid);
    await db.update(schema.orders).set({ status: "HOLD" }).where(eq(schema.orders.id, o));
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: min(-3, hungUpAt), endedAt: min(-1, hungUpAt), tryNumber: 1, callerPhone: "+18455556999", result: "declined" }).returning();
    await startHangupChecks([a.id], hungUpAt);
    expect(await step(a.id, min(5, hungUpAt))).toBe("declined try: nothing in Sola");
    expect((await order(o)).status).toBe("HOLD");
    expect((await pendingHangupChecks()).some((r) => r.attemptId === a.id)).toBe(false);
    const [old] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: `${sid}old`, amountCents: 15000, startedAt: min(-40, hungUpAt), endedAt: min(-30, hungUpAt), tryNumber: 1, result: "declined" }).returning();
    expect(await unfinishedTries(`${sid}old`)).toEqual([]);
    expect(old.id).toBeGreaterThan(0);
  });
});

describe("Payments deep check Dec 2 item 1.2: the clock's release looks at a phone cart's card tries in Sola first", () => {
  it("a cart (On hold) past its hold with a declined try Sola approved late: recorded, never cancelled; without a charge: released", async () => {
    const { releaseExpired } = await import("@/lib/orders");
    n++;
    const sid = `CAdc12${n}`;
    const o = await pendingOrder(`2027-10-${String(n).padStart(2, "0")}`, sid);
    await db.update(schema.orders).set({ status: "HOLD", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o));
    const from = `+1845555${String(6000 + n)}`;
    const started = new Date(Date.now() - 8 * 60_000);
    await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: started, endedAt: min(3, started), tryNumber: 1, callerPhone: from, result: "declined" });
    rows = [{ xRefNum: "DC12LATE", xAmount: "150.00", xEnteredDate: eastern(min(2, started)), xInvoice: from.slice(2), xMaskedCardNumber: "4xxxxxxxxxxx4242", xCardType: "Visa" }];
    await releaseExpired();
    const row = await order(o);
    expect(row.paidCents).toBe(15000);
    expect(row.status).not.toBe("CANCELLED");

    n++;
    const sid2 = `CAdc12${n}`;
    const o2 = await pendingOrder(`2027-10-${String(n).padStart(2, "0")}`, sid2);
    await db.update(schema.orders).set({ status: "HOLD", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o2));
    await db.insert(schema.phonepayAttempts).values({ orderId: o2, callSid: sid2, amountCents: 15000, startedAt: started, endedAt: min(3, started), tryNumber: 1, callerPhone: "+18455556998", result: "declined" });
    rows = [];
    await releaseExpired();
    expect((await order(o2)).status).toBe("CANCELLED");
  });
});
