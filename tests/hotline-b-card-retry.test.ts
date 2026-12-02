import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Dec 1, 2026, 12:17 PM ET (top priority, via Hark): "If a person's card does not go through, it would come back
 * to the payment line and it should say the amount they have to pay, and ask to put in the credit card number." Plus the
 * Hotline Deep Check B (phone payments) items. Simulated calls: every failure type returns the caller to the approved
 * retry line (press 1 = Sola again), 6 tries per call with the right line each time, a try that never reached Sola does
 * not count, a late approval is never charged twice, silence on Sola ends after 3 minutes, the hold stays alive, an
 * open try is checked when the call ends, and no payment link is sent when an item was taken.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SOLA_NO_RESULT_MS, keepPayHoldWhileTry, phonePayLimits, watchDecision } from "@/lib/phonepay-watch";
import { CHECK_BUDGET_MS, checkOpenPhoneTries } from "@/lib/sola-phonepay";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const says = (xml: string, key: keyof typeof PROMPTS) => xml.includes(PROMPTS[key].text.replace(/&/g, "&amp;").slice(0, 40));
let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 16500, quantity: 5, active: true }).returning())[0].id;
});
afterEach(() => vi.unstubAllGlobals());

/** A fake Sola report: approved charges in `ok`, declined in `no`. */
function sola(ok: { ref: string; cents: number; at: Date; invoice?: string }[] = [], no: { ref: string; cents: number; at: Date; invoice?: string }[] = []) {
  const voided: string[] = [];
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string; xRefNum?: string };
    if (body.xCommand === "cc:void") {
      voided.push(String(body.xRefNum));
      return new Response(JSON.stringify({ xResult: "A" }));
    }
    const rows = (list: typeof ok) => list.filter((c) => !voided.includes(c.ref)).map((c) => ({ xRefNum: c.ref, xAmount: (c.cents / 100).toFixed(2), xEnteredDate: eastern(c.at), ...(c.invoice ? { xInvoice: c.invoice } : {}) }));
    return new Response(JSON.stringify({ xResult: "S", xReportData: body.xCommand === "Report:Declined" ? rows(no) : rows(ok) }));
  }) as unknown as typeof fetch);
  return voided;
}
let day = 1;
async function payingCaller(sid: string, cents: number) {
  const date = `2027-05-${String(day++).padStart(2, "0")}`;
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: date, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: cents }).where(eq(schema.orders.id, r.orderId));
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: "+18455550177", orderId: r.orderId, data: {}, status: "in_progress" } as never).catch(() => undefined);
  return r.orderId;
}
const call = (sid: string, action: string, q: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550177" });
async function tryRow(o: number, sid: string, n: number, extra: Partial<typeof schema.phonepayAttempts.$inferInsert> = {}) {
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, tryNumber: n, amountCents: 0, startedAt: new Date(Date.now() - 60_000), callerPhone: "+18455550177", ...extra }).returning();
  return a;
}

describe("Abraham, Dec 1, 12:17 PM: the card did not go through = back to the payment line", () => {
  it("6 tries per call by default (was 3), an Admin setting", () => {
    expect(phonePayLimits({}).triesPerCall).toBe(6);
    expect(phonePayLimits({ phonePayTriesPerCall: "4" }).triesPerCall).toBe(4);
  });

  it("declined (or wrong card details): the retry line, then only key 1 goes back to Sola; no key: the line again", async () => {
    const sid = "CAhb-dec";
    const o = await payingCaller(sid, 12301);
    const a = await tryRow(o, sid, 1, { amountCents: 12301 });
    sola([], [{ ref: "D1", cents: 12301, at: new Date(Date.now() - 20_000), invoice: "8455550177" }]);
    expect(redirect(await call(sid, "phonepay-done", `o=${o}&a=${a.id}`, { DialCallStatus: "completed" }))).toBe(`phonepay-retry?o=${o}&n=1`);
    const line = await call(sid, "phonepay-retry", `o=${o}&n=1`);
    expect(says(line, "phonepay_retry")).toBe(true);
    expect(line).not.toContain("<Hangup");
    expect(redirect(line)).toBe(`phonepay-retry?o=${o}&n=1&r=1`); // no key: the question again, never an automatic redial
    expect(redirect(await call(sid, "phonepay-retry-answer", `o=${o}&n=1&r=0`, { Digits: "1" }))).toBe(`phonepay-go?o=${o}`);
    expect(redirect(await call(sid, "phonepay-retry-answer", `o=${o}&n=1&r=0`, { Digits: "0" }))).toBe(`phonepay-retry?o=${o}&n=1&r=1`); // no payment link option
  });

  it("tries 1 to 4: phonepay_retry; try 5: phonepay_retry_last (Owner emailed); after try 6: phonepay_failed and the call ends (Owner emailed)", async () => {
    const sid = "CAhb-six";
    const o = await payingCaller(sid, 12302);
    for (const n of [1, 2, 3, 4]) {
      const xml = await call(sid, "phonepay-retry", `o=${o}&n=${n}`);
      expect([says(xml, "phonepay_retry"), xml.includes("<Hangup")]).toEqual([true, false]);
    }
    h.emails.length = 0;
    const five = await call(sid, "phonepay-retry", `o=${o}&n=5`);
    expect([says(five, "phonepay_retry_last"), five.includes("<Hangup")]).toEqual([true, false]);
    expect(h.emails.some((e) => /failed 5 times/.test(e.subject))).toBe(true);
    const six = await call(sid, "phonepay-retry", `o=${o}&n=6`);
    expect([says(six, "phonepay_failed"), six.includes("<Hangup")]).toEqual([true, true]);
    expect(h.emails.some((e) => /failed 6 times/.test(e.subject))).toBe(true);
  });

  it("Sola error, Sola timeout, unclear result, silence on Sola: after the second look, the retry line (counted), never a goodbye", async () => {
    for (const kind of ["check_failed", "silence", "unclear"] as const) {
      const sid = `CAhb-${kind}`;
      const o = await payingCaller(sid, 12303);
      const a = await tryRow(o, sid, 2, { amountCents: 12303, ...(kind === "silence" ? { solaSeen: "silence" } : {}) });
      if (kind === "check_failed") vi.stubGlobal("fetch", (async () => new Response("down", { status: 500 })) as unknown as typeof fetch);
      else if (kind === "unclear") sola([{ ref: "U1", cents: 12303, at: new Date(Date.now() - 30_000) }, { ref: "U2", cents: 12303, at: new Date(Date.now() - 20_000) }]);
      else sola();
      const xml = await call(sid, "pay-unconfirmed", `o=${o}&a=${a.id}&n=2&c=1`);
      expect(redirect(xml)).toMatch(new RegExp(`^phonepay-retry\\?o=${o}&n=2`));
      expect(xml).not.toContain("<Hangup");
    }
  });

  it("a try that never reached Sola (no answer on both numbers, SIP failure): not counted, back to the retry line", async () => {
    const sid = "CAhb-nr";
    const o = await payingCaller(sid, 12304);
    const a = await tryRow(o, sid, 1, { amountCents: 12304 });
    sola();
    const xml = await call(sid, "phonepay-done", `o=${o}&a=${a.id}&b=1`, { DialCallStatus: "failed" });
    expect(redirect(xml)).toBe(`phonepay-retry?o=${o}&n=0&nc=1`);
    const [row] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a.id));
    expect(row.result).toBe("not_connected");
    h.emails.length = 0;
    const line = await call(sid, "phonepay-retry", `o=${o}&n=0&nc=1`);
    expect(says(line, "phonepay_retry")).toBe(true);
    expect(h.emails).toEqual([]); // not a real try: no Owner email
  });

  it("the Sola line never joined (queue left, full, error; or answered but dropped before joining): not counted, retry line", async () => {
    for (const [i, how] of (["leave", "queue-full", "error", "nj"] as const).entries()) {
      const sid = `CAhb-q${i}`;
      const o = await payingCaller(sid, 12305);
      const a = await tryRow(o, sid, 1, { amountCents: 12305 });
      sola();
      const xml = await call(sid, "phonepay-done", `o=${o}&a=${a.id}${how === "nj" ? "&nj=1" : ""}`, how === "nj" ? { DialCallStatus: "completed" } : { QueueResult: how });
      expect(redirect(xml)).toBe(`phonepay-retry?o=${o}&n=0&nc=1`);
      expect((await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a.id)))[0].result).toBe("not_connected");
    }
  });

  it("the call to Sola never joined: a charge found in Sola still counts (paid), never a second try", async () => {
    const sid = "CAhb-qpaid";
    const o = await payingCaller(sid, 12306);
    const a = await tryRow(o, sid, 1, { amountCents: 12306 });
    sola([{ ref: "QP", cents: 12306, at: new Date(Date.now() - 20_000), invoice: "8455550177" }]);
    expect(redirect(await call(sid, "phonepay-done", `o=${o}&a=${a.id}`, { QueueResult: "leave" }))).toBe(`pay-approved?o=${o}`);
  });

  it("before a new try the previous try is looked at again: a late approval is paid, never charged twice", async () => {
    const sid = "CAhb-late";
    const o = await payingCaller(sid, 12307);
    await tryRow(o, sid, 1, { amountCents: 12307, result: "declined", startedAt: new Date(Date.now() - 3 * 60_000), endedAt: new Date(Date.now() - 2 * 60_000) });
    sola([{ ref: "LATE", cents: 12307, at: new Date(Date.now() - 150_000), invoice: "8455550177" }]);
    const xml = await call(sid, "phonepay-go", `o=${o}`);
    expect(redirect(xml)).toBe(`pay-approved?o=${o}`);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.paidCents).toBe(12307);
    expect((await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.callSid, sid))).length).toBe(1); // no new try started
  });

  it("silence on Sola: after about 3 minutes with no result the watcher hangs up the Sola line (helper on or off)", () => {
    const start = new Date("2026-12-01T17:00:00Z");
    const a = { startedAt: start, endedAt: null, amountCents: 100, result: null, bridgedAt: new Date(start.getTime() + 20_000) };
    expect(watchDecision(a, [], new Date(start.getTime() + 20_000 + SOLA_NO_RESULT_MS - 1000))).toBe("wait");
    expect(watchDecision(a, [], new Date(start.getTime() + 20_000 + SOLA_NO_RESULT_MS))).toBe("silence");
  });

  it("the order's hold is kept alive while a try is open (never brought back once ended)", async () => {
    const sid = "CAhb-hold";
    const o = await payingCaller(sid, 12308);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() + 60_000) }).where(eq(schema.orders.id, o));
    await keepPayHoldWhileTry(o);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect(row.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 5 * 60_000);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, o));
    await keepPayHoldWhileTry(o);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0].holdExpiresAt!.getTime()).toBeLessThan(Date.now());
  });

  it("the whole after-call check stays under 10 seconds (Twilio waits 15)", () => {
    expect(CHECK_BUDGET_MS).toBeLessThanOrEqual(10_000);
  });
});

describe("Hotline deep check B item 9: a phone card charge nobody checked is still found", () => {
  it("the caller hung up on Sola's line: the call-end check finds the approved charge, and the order is paid (not released)", async () => {
    const sid = "CAhb-hung";
    const o = await payingCaller(sid, 10000);
    await tryRow(o, sid, 1, { amountCents: 10000, startedAt: new Date(Date.now() - 2 * 60_000) });
    sola([{ ref: "HUNG", cents: 10000, at: new Date(Date.now() - 60_000), invoice: "8455550177" }]);
    expect(await checkOpenPhoneTries({ callSid: sid })).toEqual([o]);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
    expect([row.paidCents, row.status]).toEqual([10000, "CONFIRMED"]);
  });

  it("the 5-minute job only checks tries open 20 minutes or more (a try still going on is left to its call)", async () => {
    const sid = "CAhb-young";
    const o = await payingCaller(sid, 10001);
    const a = await tryRow(o, sid, 1, { amountCents: 10001, startedAt: new Date(Date.now() - 2 * 60_000) });
    sola();
    expect(await checkOpenPhoneTries({ olderThanMin: 20 })).toEqual([]);
    expect((await db.select().from(schema.phonepayAttempts).where(and(eq(schema.phonepayAttempts.id, a.id))))[0].result).toBeNull();
  });
});

describe("Hotline deep check B items 2, 12, 33", () => {
  it("item 12: a wrong-amount charge without this caller's phone (typed by staff in Sola) is never voided automatically", async () => {
    const sid = "CAhb-staff";
    const o = await payingCaller(sid, 10002);
    const a = await tryRow(o, sid, 1, { amountCents: 10002 });
    const voided = sola([{ ref: "STAFF", cents: 4500, at: new Date(Date.now() - 20_000) }]);
    const { checkPhonePayTry } = await import("@/lib/sola-phonepay");
    await checkPhonePayTry(o, a.id, 10002, { waitMs: 0 });
    expect(voided).toEqual([]);
  });

  it("item 12: the same charge with this caller's phone on it is still voided (as before)", async () => {
    const sid = "CAhb-mine";
    // no other caller paying at the same time (the earlier tests' tries are closed)
    await db.update(schema.phonepayAttempts).set({ endedAt: new Date(Date.now() - 3600_000) });
    const o = await payingCaller(sid, 10003);
    const a = await tryRow(o, sid, 1, { amountCents: 10003 });
    const voided = sola([{ ref: "MINE", cents: 4500, at: new Date(Date.now() - 20_000), invoice: "8455550177" }]);
    const { checkPhonePayTry } = await import("@/lib/sola-phonepay");
    await checkPhonePayTry(o, a.id, 10003, { waitMs: 0 });
    expect(voided).toEqual(["MINE"]);
  });

  it("item 2 and audit 33 (source): a recording that cannot be paused goes to the payment link menu; no link when an item was taken", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toMatch(/Card payment not started: the call recording could not be paused; payment link instead"\)[^\n]*\n\s+return back\(vr, "paylink", \{ o \}\);/);
    expect(src).toMatch(/if \(taken\.length\) \{[\s\S]{0,900}?return "taken";/);
    expect(src).toContain('if (sent === "taken") {\n    sp(vr, ctx, "link_failed");');
  });
});

describe("audit (Dec 1, 2026): before a new try, one check only (Twilio waits 15 seconds)", () => {
  it("with a previous declined try and two older unclear tries, only the previous try is looked at again", async () => {
    const sid = "CAhb-one";
    const o = await payingCaller(sid, 12309);
    const now = Date.now();
    await tryRow(o, sid, 1, { amountCents: 12309, result: "unclear", unclearRefs: "X1", startedAt: new Date(now - 9 * 60_000), endedAt: new Date(now - 8 * 60_000) });
    await tryRow(o, sid, 2, { amountCents: 12309, result: "check_failed", startedAt: new Date(now - 6 * 60_000), endedAt: new Date(now - 5 * 60_000) });
    await tryRow(o, sid, 3, { amountCents: 12309, result: "declined", startedAt: new Date(now - 3 * 60_000), endedAt: new Date(now - 2 * 60_000) });
    let reports = 0;
    vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
      if (String(body.xCommand ?? "").startsWith("Report:")) reports++;
      return new Response(JSON.stringify({ xResult: "S", xReportData: [] }));
    }) as unknown as typeof fetch);
    await call(sid, "phonepay-go", `o=${o}`);
    expect(reports).toBeLessThanOrEqual(3); // one check (up to 3 looks), never one per earlier try
  });
});
