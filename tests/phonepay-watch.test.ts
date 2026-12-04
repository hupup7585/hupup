import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Sola PhonePay safety (Abraham, Nov 17, 2026, Missing Items 4 and 5). In-memory database; Sola and Twilio are stand-ins. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { classifyTry, isPhonePayInvoice, type SolaTxn } from "@/lib/sola-phonepay";
import { blockIfTooManyDeclines, isPhonePayBlocked, phonePayLimits, runWatchChunk, unlockNumber, verifyWatch, watchDecision, watchUrl, WATCH_STOP_MS } from "@/lib/phonepay-watch";

const start = new Date("2026-11-18T15:00:00Z");
const txn = (o: Partial<SolaTxn>): SolaTxn => ({ refNum: "R1", amountCents: 15000, at: new Date(start.getTime() + 30_000), invoice: "8454157585", last4: "4242", cardType: "Visa", approved: true, ...o });

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.AUTH_SECRET = "test-secret";
});

describe("Invoice field: PhonePay charges carry a phone number (or nothing), never our order number", () => {
  it("phone numbers and empty count; order numbers do not", () => {
    expect(isPhonePayInvoice("8454157585")).toBe(true);
    expect(isPhonePayInvoice("(845) 415-7585")).toBe(true);
    expect(isPhonePayInvoice("18454157585")).toBe(true);
    expect(isPhonePayInvoice(null)).toBe(true);
    expect(isPhonePayInvoice("1042")).toBe(false);
    // the payment check now finds a PhonePay charge that has the phone number in Invoice
    expect(classifyTry([txn({})], { amountCents: 15000, from: start, to: new Date(start.getTime() + 60_000) }, new Set()).kind).toBe("paid");
    expect(classifyTry([txn({ invoice: "1042" })], { amountCents: 15000, from: start, to: new Date(start.getTime() + 60_000) }, new Set()).kind).toBe("none");
  });
});

describe("watching Sola while the call to Sola is up", () => {
  const a = { startedAt: start, endedAt: null, amountCents: 15000, result: null };
  it("a decline of this try's amount = hang up now (before Sola asks for a new amount); approved too", () => {
    expect(watchDecision(a, [txn({ approved: false })], new Date(start.getTime() + 40_000))).toBe("declined");
    expect(watchDecision(a, [txn({})], new Date(start.getTime() + 40_000))).toBe("approved");
  });
  it("deep check 06:00 M38: another caller's charge of the same amount never cuts this call short", () => {
    const now = new Date(start.getTime() + 40_000);
    const mineA = { ...a, callerPhone: "+18455550111" };
    // the same amount from another caller at the same time: not certain, so this line is not cut
    expect(watchDecision(mineA, [txn({ approved: false })], now, new Set(), false)).toBe("declined");
    expect(watchDecision(mineA, [txn({ approved: false })], now, new Set(), true)).toBe("wait");
    // a charge carrying this caller's own phone is certain even then; another caller's phone next to it is left out
    expect(watchDecision(mineA, [txn({ refNum: "R2", invoice: "8455550222" }), txn({ invoice: "8455550111", approved: false })], now, new Set(), true)).toBe("declined");
    expect(watchDecision(mineA, [txn({ invoice: "8455550111" })], now, new Set(), true)).toBe("approved");
  });
  it("other amounts, our order numbers, older charges and used refs are ignored; no result for 3 minutes = silence (Abraham, Dec 1, 2026)", () => {
    const now = new Date(start.getTime() + 40_000);
    expect(watchDecision(a, [txn({ amountCents: 999 }), txn({ invoice: "1042" }), txn({ at: new Date(start.getTime() - 5 * 60_000) })], now)).toBe("wait");
    expect(watchDecision(a, [txn({})], now, new Set(["R1"]))).toBe("wait");
    // Abraham, Dec 1, 2026, 12:17 PM ET (replaces Nov 18's "no time limit"): still watching under 3 minutes; with no
    // result for about 3 minutes the watcher hangs up the Sola line (silence), then a failed try (the retry line)
    expect(watchDecision(a, [], new Date(start.getTime() + 2 * 60_000))).toBe("wait");
    expect(watchDecision(a, [], new Date(start.getTime() + 3 * 60_000))).toBe("silence");
    expect(watchDecision(a, [], new Date(start.getTime() + 10 * 60_000))).toBe("silence");
    expect(watchDecision(a, [], new Date(start.getTime() + WATCH_STOP_MS))).toBe("stop");
    expect(watchDecision({ ...a, solaSeen: "silence" }, [], now)).toBe("stop");
    expect(watchDecision({ ...a, endedAt: now }, [txn({})], now)).toBe("stop");
  });
  it("runWatchChunk hangs up the call to Sola once a charge shows, and notes what it saw", async () => {
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAwatch", amountCents: 15000, startedAt: start, payLegSid: "CAleg" }).returning();
    let calls = 0;
    const fetcher = (async (_u: string, init: { body: string }) => {
      calls++;
      const cmd = JSON.parse(init.body).xCommand;
      const rows = calls > 2 && cmd === "Report:Declined" ? [{ xRefNum: "D9", xAmount: "150.00", xEnteredDate: "2026-11-18 10:00:40", xInvoice: "8454157585" }] : [];
      return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
    }) as unknown as typeof fetch;
    process.env.SOLA_API_KEY = "test";
    let t = start.getTime() + 10_000;
    const ended: string[] = [];
    const waits: number[] = [];
    const more = await runWatchChunk(att.id, 30_000, { fetcher, declineWaitMs: 6000, helperOn: false, now: () => new Date(t), sleep: async (ms) => void (waits.push(ms), (t += ms)), end: async (x) => void ended.push(x.payLegSid ?? "") });
    expect(more).toBe(false);
    expect(ended).toEqual(["CAleg"]);
    // checked every second, then waited while Sola said the result, then hung up (Abraham, Nov 18, 2026)
    expect(waits.slice(0, -1).every((w) => w === 1000)).toBe(true);
    expect(waits.at(-1)).toBe(6000);
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, att.id));
    expect(after.solaSeen).toBe("declined");
  });
  it("phone pass 4 #3, #4: a database error on one look never stops the watcher; a chunk stops looking 10 seconds early", async () => {
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAwatch4", amountCents: 16000, startedAt: start, payLegSid: "CAleg4" }).returning();
    let calls = 0;
    const fetcher = (async (_u: string, init: { body: string }) => {
      calls++;
      const cmd = JSON.parse(init.body).xCommand;
      const rows = calls > 4 && cmd === "Report:Declined" ? [{ xRefNum: "D16", xAmount: "160.00", xEnteredDate: "2026-11-18 10:00:40", xInvoice: "8454157585" }] : [];
      return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
    }) as unknown as typeof fetch;
    process.env.SOLA_API_KEY = "test";
    const real = db.select.bind(db);
    let failOnce = true;
    const spy = vi.spyOn(db, "select").mockImplementation(((...args: unknown[]) => {
      if (failOnce) {
        failOnce = false;
        throw new Error("Connection terminated unexpectedly");
      }
      return (real as (...x: unknown[]) => unknown)(...args);
    }) as never);
    let t = start.getTime() + 10_000;
    const ended: string[] = [];
    try {
      const more = await runWatchChunk(att.id, 30_000, { fetcher, declineWaitMs: 6000, helperOn: false, now: () => new Date(t), sleep: async (ms) => void (t += ms), end: async (x) => void ended.push(x.payLegSid ?? "") });
      expect(more).toBe(false);
      expect(ended).toEqual(["CAleg4"]); // the decline still hung up the Sola line after the failed look
    } finally {
      spy.mockRestore();
    }
    // nothing shows: the 40-second chunk looks for 30 seconds, then hands over to the next chunk
    const [att2] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAwatch5", amountCents: 17000, startedAt: start, payLegSid: "CAleg5" }).returning();
    const quiet = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [] }))) as unknown as typeof fetch;
    let t2 = start.getTime() + 10_000;
    const began = t2;
    expect(await runWatchChunk(att2.id, 40_000, { fetcher: quiet, helperOn: false, now: () => new Date(t2), sleep: async (ms) => void (t2 += ms), end: async () => undefined })).toBe(true);
    expect(t2 - began).toBeLessThanOrEqual(31_000);
  });
  it("approved: Sola reads the reference and hangs up by itself; we never cut it off", async () => {
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAok", amountCents: 15000, startedAt: start, payLegSid: "CAleg2" }).returning();
    const fetcher = (async (_u: string, init: { body: string }) =>
      new Response(JSON.stringify({ xResult: "S", xReportData: JSON.parse(init.body).xCommand === "Report:Approved" ? [{ xRefNum: "OK7", xAmount: "150.00", xEnteredDate: "2026-11-18 10:00:20", xInvoice: "8455550100" }] : [] }))) as unknown as typeof fetch;
    let t = start.getTime() + 10_000;
    const ended: string[] = [];
    expect(await runWatchChunk(att.id, 30_000, { fetcher, declineWaitMs: 6000, helperOn: false, now: () => new Date(t), sleep: async (ms) => void (t += ms), end: async (x) => void ended.push(x.payLegSid ?? "") })).toBe(false);
    expect(ended).toEqual([]);
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, att.id));
    expect(after.solaSeen).toBe("approved");
  });
  it("the watcher address is signed", () => {
    const s = new URL(watchUrl(7)).searchParams.get("s");
    expect(verifyWatch(7, s)).toBe(true);
    expect(verifyWatch(8, s)).toBe(false);
    expect(verifyWatch(7, "nope")).toBe(false);
  });
});

describe("limits: tries per call and declines per phone in 24 hours (Admin settings)", () => {
  it("defaults 6 (Abraham, Dec 1, 2026; was 3) and 5; Admin values used when sensible", () => {
    expect(phonePayLimits({})).toMatchObject({ triesPerCall: 6, callsPerDay: 5 });
    expect(phonePayLimits({ phonePayTriesPerCall: "4", phonePayCallsPerDay: "2" })).toMatchObject({ triesPerCall: 4, callsPerDay: 2 });
    expect(phonePayLimits({ phonePayTriesPerCall: "0", phonePayCallsPerDay: "x" })).toMatchObject({ triesPerCall: 6, callsPerDay: 5 });
  });
  it("the 5th decline in 24 hours blocks the number, emails the Owner; staff unlock it", async () => {
    const phone = "+18455550123";
    for (let i = 0; i < 4; i++) await db.insert(schema.phonepayAttempts).values({ callSid: `CAd${i}`, amountCents: 15000, callerPhone: phone, result: "declined" });
    expect(await blockIfTooManyDeclines(phone, 5, "order #1042")).toBe(false);
    await db.insert(schema.phonepayAttempts).values({ callSid: "CAd5", amountCents: 15000, callerPhone: phone, result: "declined" });
    h.emails.length = 0;
    expect(await blockIfTooManyDeclines(phone, 5, "order #1042")).toBe(true);
    // (the earlier test's broken database also sends the hourly "Settings could not be read" alert, deep check Dec 2 item 5)
    expect(h.emails.filter((x) => !x.includes("Settings could not be read"))[0]).toBe("Hup Up Attractions: card payment by phone blocked for (845) 555-0123");
    expect(await isPhonePayBlocked(phone)).toBe(true);
    const [b] = await db.select().from(schema.phonepayBlocks).where(eq(schema.phonepayBlocks.phone, phone));
    await unlockNumber(b.id, 1);
    expect(await isPhonePayBlocked(phone)).toBe(false);
  });
  it("the call flow uses the settings, starts the watcher, and a blocked number gets the payment link (no new spoken line)", () => {
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).not.toContain("PHONEPAY_MAX_TRIES");
    expect(f).toContain("await startPayWatch(attempt.id);");
    expect(f).toMatch(/if \(await isPhonePayBlocked\(callerPhoneOf\(ctx\)\)\) \{[\s\S]{0,300}?return back\(vr, "paylink", \{ o \}\);/); // now also in the call log (Nov 22, 2026)
    expect(f).toContain("blockIfTooManyCalls(callerPhoneOf(ctx), ctx.callSid, limits.callsPerDay");
    expect(readFileSync("src/app/admin/(app)/phone/card-blocks/page.tsx", "utf8")).toContain("await requireAdmin()");
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('"/admin/phone/card-blocks", CreditCard, "Card blocks", OS]');
  });
});

describe("matching each charge to its own call (Abraham, Nov 18, 2026): never guess", () => {
  const want = { amountCents: 15000, from: start, to: new Date(start.getTime() + 90_000) };
  it("the customer's phone in Invoice picks this caller's charge even when another caller paid the same amount", () => {
    const mine = txn({ refNum: "A", invoice: "8455550100" });
    const theirs = txn({ refNum: "B", invoice: "8455550199" });
    const c = classifyTry([mine, theirs], { ...want, phone: "+18455550100" }, new Set());
    expect(c.kind).toBe("paid");
    expect(c.paid?.refNum).toBe("A");
    expect(c.byPhone).toBe(true);
  });
  it("two charges of the amount with no phone to tell them apart = not certain", () => {
    const c = classifyTry([txn({ refNum: "A", invoice: "8454157585" }), txn({ refNum: "B", invoice: "8454157585" })], { ...want, phone: "+18455550100" }, new Set());
    expect(c.kind).toBe("ambiguous");
  });
  it("box 147 is still the approved wording; since Abraham's Dec 1, 2026 rule an unclear try comes back to the retry line", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.phonepay_unclear.text).toBe("Sorry, we could not confirm your payment. To try again, press 1.");
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).toContain('if (r.result === "unclear" || r.result === "check_failed" || attempt?.solaSeen === "silence") return back(vr, "pay-unconfirmed", { o, a, n });'); // Abraham, Nov 29, 2026: the card payment not confirmed path
    // Abraham, Dec 1, 2026, 12:17 PM ET: every failure, an unclear one too, plays the approved retry line (press 1)
    expect(f).not.toContain('sp(g, ctx, "phonepay_unclear"');
    expect(f).toContain('sp(g, ctx, n === max - 1 ? "phonepay_retry_last" : "phonepay_retry"');
  });
});

describe("calls with card tries per number in 24 hours (Abraham, Nov 18, 2026)", () => {
  it("the 6th call with card tries is blocked (5 earlier calls); tries on the same call count once; the Owner is emailed", async () => {
    const { blockIfTooManyCalls, cardCallsLast24h } = await import("@/lib/phonepay-watch");
    const phone = "+18455550177";
    for (let i = 0; i < 5; i++) for (let t = 0; t < 2; t++) await db.insert(schema.phonepayAttempts).values({ callSid: `CAcall${i}`, amountCents: 15000, callerPhone: phone });
    expect(await cardCallsLast24h(phone, "CAnow")).toBe(5);
    expect(await cardCallsLast24h(phone, "CAcall4")).toBe(4);
    expect(await blockIfTooManyCalls(phone, "CAcall4", 5, "order #1042")).toBe(false);
    h.emails.length = 0;
    expect(await blockIfTooManyCalls(phone, "CAnow", 5, "order #1042")).toBe(true);
    expect(h.emails[0]).toBe("Hup Up Attractions: card payment by phone blocked for (845) 555-0177");
  });
});


describe("Sola hang-up helper (Abraham, Nov 18, 2026, option a)", () => {
  const declinedAt = (cmd: string) => (cmd === "Report:Declined" ? [{ xRefNum: "H1", xAmount: "150.00", xEnteredDate: "2026-11-18 10:00:20", xInvoice: "8455550100" }] : []);
  const declinedFetcher = (async (_u: string, init: { body: string }) => new Response(JSON.stringify({ xResult: "S", xReportData: declinedAt(JSON.parse(init.body).xCommand) }))) as unknown as typeof fetch;
  const emptyFetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [] }))) as unknown as typeof fetch;
  const clock = () => {
    let t = start.getTime() + 10_000;
    return { now: () => new Date(t), sleep: async (ms: number) => void (t += ms) };
  };

  it("the helper is told the result and hangs up itself; the watcher does not cut Sola off", async () => {
    const { helperHangup } = await import("@/lib/phonepay-watch");
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAh1", amountCents: 15000, startedAt: start, payLegSid: "CAlegh1" }).returning();
    const ended: string[] = [];
    const end = async (x: { payLegSid: string | null }) => void ended.push(x.payLegSid ?? "");
    const told: number[] = [];
    const helper = async (id: number) => {
      told.push(id);
      await helperHangup(id, end); // the helper's call back to us once Sola stops talking
      return true;
    };
    expect(await runWatchChunk(att.id, 30_000, { fetcher: declinedFetcher, helperOn: true, helper, declineWaitMs: 6000, end, ...clock() })).toBe(false);
    expect(told).toEqual([att.id]);
    expect(ended).toEqual(["CAlegh1"]); // hung up once, by the helper
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, att.id));
    expect(after.helperEndedAt).not.toBeNull();
  });

  it("helper not listening: option c (wait the set seconds after a decline, then hang up)", async () => {
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAh2", amountCents: 15000, startedAt: start, payLegSid: "CAlegh2" }).returning();
    const ended: string[] = [];
    const waits: number[] = [];
    const c = clock();
    await runWatchChunk(att.id, 30_000, { fetcher: declinedFetcher, helperOn: true, helper: async () => false, declineWaitMs: 6000, end: async (x) => void ended.push(x.payLegSid ?? ""), now: c.now, sleep: async (ms) => (waits.push(ms), c.sleep(ms)) });
    expect(ended).toEqual(["CAlegh2"]);
    expect(waits.at(-1)).toBe(6000);
  });

  it("helper listening but never hangs up: after 15 seconds we hang up a decline; an approval is never cut off", async () => {
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAh3", amountCents: 15000, startedAt: start, payLegSid: "CAlegh3" }).returning();
    const ended: string[] = [];
    await runWatchChunk(att.id, 30_000, { fetcher: declinedFetcher, helperOn: true, helper: async () => true, declineWaitMs: 6000, end: async (x) => void ended.push(x.payLegSid ?? ""), ...clock() });
    expect(ended).toEqual(["CAlegh3"]);
    const [ok] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAh4", amountCents: 15000, startedAt: start, payLegSid: "CAlegh4" }).returning();
    const approvedFetcher = (async (_u: string, init: { body: string }) =>
      new Response(JSON.stringify({ xResult: "S", xReportData: JSON.parse(init.body).xCommand === "Report:Approved" ? [{ xRefNum: "OK9", xAmount: "150.00", xEnteredDate: "2026-11-18 10:00:20", xInvoice: "8455550100" }] : [] }))) as unknown as typeof fetch;
    const ended2: string[] = [];
    await runWatchChunk(ok.id, 30_000, { fetcher: approvedFetcher, helperOn: true, helper: async () => true, end: async (x) => void ended2.push(x.payLegSid ?? ""), ...clock() });
    expect(ended2).toEqual([]);
  });

  it("the helper can only hang up once Sola's record shows a result", async () => {
    const { helperHangup } = await import("@/lib/phonepay-watch");
    const [att] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAh5", amountCents: 15000, startedAt: start, payLegSid: "CAlegh5" }).returning();
    const ended: string[] = [];
    const end = async (x: { payLegSid: string | null }) => void ended.push(x.payLegSid ?? "");
    expect(await helperHangup(att.id, end)).toEqual({ hungUp: false });
    await db.update(schema.phonepayAttempts).set({ solaSeen: "approved" }).where(eq(schema.phonepayAttempts.id, att.id));
    expect(await helperHangup(att.id, end)).toEqual({ hungUp: true });
    expect(await helperHangup(att.id, end)).toEqual({ hungUp: false }); // once
    expect(ended).toEqual(["CAlegh5"]);
  });

  it("silence check (P1 fix, Abraham Dec 3, 2026): Sola checked once more; a result is used, otherwise NOTHING is hung up", async () => {
    const { helperSilence } = await import("@/lib/phonepay-watch");
    process.env.SOLA_API_KEY = "test";
    const now = new Date(start.getTime() + 40_000);
    const [found] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAs1", amountCents: 15000, startedAt: start, payLegSid: "CAlegs1" }).returning();
    const ended: string[] = [];
    const end = async (x: { payLegSid: string | null }) => void ended.push(x.payLegSid ?? "");
    expect(await helperSilence(found.id, { fetcher: declinedFetcher, end, now })).toEqual({ result: "declined" });
    expect(ended).toEqual([]); // the helper hangs up at the end of Sola's sentence, as usual
    const [none] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAs2", amountCents: 15000, startedAt: start, payLegSid: "CAlegs2" }).returning();
    expect(await helperSilence(none.id, { fetcher: emptyFetcher, end, now })).toEqual({ result: null });
    expect(ended).toEqual([]); // never hung up by the silence check
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, none.id));
    expect(after.solaSeen).toBeNull();
    expect(after.helperEndedAt).toBeNull(); // the helper may check again
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).toContain('if (r.result === "unclear" || r.result === "check_failed" || attempt?.solaSeen === "silence") return back(vr, "pay-unconfirmed", { o, a, n });');
    // the watcher's own 3-minute silence: noted, never a hang-up
    const w = readFileSync("src/lib/phonepay-watch.ts", "utf8");
    const block = w.slice(w.indexOf('if (d === "silence") {'), w.indexOf('if (d !== "wait") {'));
    expect(block).not.toContain("endSolaLeg");
    expect(block).not.toContain("deps.end");
  });

  it("silence check (P1 fix): the watcher keeps looking after 3 minutes of no result and never hangs up", async () => {
    const [t] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAs3", amountCents: 15000, startedAt: new Date(Date.now() - 4 * 60_000), payLegSid: "CAlegs3" }).returning();
    const ended: string[] = [];
    let clock = Date.now();
    const still = await runWatchChunk(t.id, 5_000, { fetcher: emptyFetcher, now: () => new Date(clock), sleep: async (ms) => void (clock += ms), end: async (x) => void ended.push(x.payLegSid ?? ""), helperOn: false });
    expect(ended).toEqual([]);
    expect(still).toBe(true); // still watching (the next chunk goes on)
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, t.id));
    expect(after.solaSeen).toBeNull();
  });

  it("the helper's addresses are signed; silence seconds are an Admin setting (20 to start)", async () => {
    const { helperUrl, verifyHelper, silenceSeconds } = await import("@/lib/phonepay-watch");
    const h = new URL(helperUrl(9, "hangup"));
    expect(verifyHelper(9, "hangup", h.searchParams.get("s"))).toBe(true);
    expect(verifyHelper(9, "silence", h.searchParams.get("s"))).toBe(false);
    expect(verifyHelper(10, "hangup", h.searchParams.get("s"))).toBe(false);
    expect(silenceSeconds({})).toBe(20);
    expect(silenceSeconds({ phonePaySilenceSeconds: "30" })).toBe(30);
    expect(silenceSeconds({ phonePaySilenceSeconds: "2" })).toBe(20);
    const { SETTING_DEFAULTS: DEFAULT_SETTINGS } = await import("@/lib/settings");
    expect(DEFAULT_SETTINGS.solaListenOn).toBe(false); // off until the real test call
    expect(DEFAULT_SETTINGS.phonePaySilenceSeconds).toBe("20");
  });

  it("TwiML: the call to Sola's sound goes to the helper (both directions, which one is Sola's), never recorded", async () => {
    const { startSolaListen } = await import("@/lib/phonepay-watch");
    const { currentTryKey } = await import("@/lib/sola-listen-key");
    const twilio = (await import("twilio")).default;
    const vr = new twilio.twiml.VoiceResponse();
    await startSolaListen(vr as never, 12, "outbound", { phonePaySilenceSeconds: "25" });
    const x = vr.toString();
    // P1 item 3 (Dec 3, 2026): the stream address holds the try's key from the key that changes by itself
    const key = await currentTryKey(12);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(x).toContain(`<Stream url="wss://hupup-sola-listen.hupup-attractions.workers.dev/stream/12/${key}" track="both_tracks" name="sola-12">`);
    expect(x).toContain('<Parameter name="solaTrack" value="outbound"/>');
    expect(x).toContain('<Parameter name="silenceSec" value="25"/>');
    expect(x).toContain('<Parameter name="pauseMs" value="500"/>');
    expect(x).toContain('<Parameter name="maxSec" value="600"/>');
    expect(x).not.toContain("record");
    // P1 item 4: the pause and the longest listening time come from Admin
    const vr2 = new twilio.twiml.VoiceResponse();
    await startSolaListen(vr2 as never, 12, "outbound", { solaListenPauseMs: "800", solaListenMaxMinutes: "4" });
    expect(vr2.toString()).toContain('<Parameter name="pauseMs" value="800"/>');
    expect(vr2.toString()).toContain('<Parameter name="maxSec" value="240"/>');
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).toContain('const listenD = listenOn(s as never, "direct");');
    expect(f).toContain('if (listenD) await startSolaListen(vr, attempt.id, "outbound", s as never);');
    expect(f).toContain('if (listenOn(s as never, "music")) await startSolaListen(vr, a, "inbound", s as never);');
    expect(f).toContain('if (listenB) await startSolaListen(vr, a, "outbound", s as never);');
  });

  it("P1 item 4: the steps it listens on, the longest time and the pause are Admin choices (bad values fall back)", async () => {
    const { listenOn, listenSteps, listenMaxMinutes, listenPauseMs } = await import("@/lib/phonepay-watch");
    expect(listenSteps({})).toEqual(["direct", "music", "backup"]);
    expect(listenOn({}, "direct")).toBe(false); // switch Off
    expect(listenOn({ solaListenOn: true }, "music")).toBe(true);
    expect(listenOn({ solaListenOn: true, solaListenSteps: "direct" }, "music")).toBe(false);
    expect(listenOn({ solaListenOn: true, solaListenSteps: "direct,backup" }, "backup")).toBe(true);
    expect(listenOn({ solaListenOn: true, solaListenSteps: "" }, "direct")).toBe(false);
    expect(listenMaxMinutes({})).toBe(10);
    expect(listenMaxMinutes({ solaListenMaxMinutes: "0" })).toBe(10);
    expect(listenMaxMinutes({ solaListenMaxMinutes: "30" })).toBe(30);
    expect(listenPauseMs({})).toBe(500);
    expect(listenPauseMs({ solaListenPauseMs: "50" })).toBe(500);
    expect(listenPauseMs({ solaListenPauseMs: "1500" })).toBe(1500);
  });
});

describe("the helper itself (cloudflare/sola-listen-worker.js)", () => {
  const tone = (n = 160) => {
    // a loud mu-law frame (alternating large samples) and a silent one
    return btoa(String.fromCharCode(...Array.from({ length: n }, (_, i) => (i % 2 ? 0x10 : 0x90))));
  };
  const quiet = (n = 160) => btoa(String.fromCharCode(...Array.from({ length: n }, () => 0xff)));

  it("measures loudness: Sola talking vs silence", async () => {
    const { frameRms } = await import("../cloudflare/sola-listen-worker.js");
    expect(frameRms(tone())).toBeGreaterThan(700);
    expect(frameRms(quiet())).toBeLessThan(50);
  });

  it("after the result: hangs up once Sola has been quiet for half a second, not while Sola talks", async () => {
    const { SolaListen } = await import("../cloudflare/sola-listen-worker.js");
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string) => (calls.push(String(u)), new Response("{}"))) as typeof fetch;
    const realNow = Date.now;
    let t = 1_000_000;
    Date.now = () => t;
    try {
      const d = new SolaListen({});
      d.onMessage(JSON.stringify({ event: "start", start: { customParameters: { hangup: "https://x/hangup", silence: "https://x/silence", solaTrack: "inbound", pauseMs: "500", silenceSec: "20" } } }));
      d.onMessage(JSON.stringify({ event: "media", media: { track: "inbound", payload: tone() } }));
      d.resultAt = t; // our site: Sola's record shows the result
      for (let i = 0; i < 3; i++) {
        t += 100;
        d.onMessage(JSON.stringify({ event: "media", media: { track: "inbound", payload: tone() } })); // Sola still talking
        d.tick();
      }
      expect(calls).toEqual([]);
      for (let i = 0; i < 6; i++) {
        t += 100;
        d.onMessage(JSON.stringify({ event: "media", media: { track: "inbound", payload: quiet() } }));
        d.tick();
      }
      expect(calls).toEqual(["https://x/hangup"]);
    } finally {
      globalThis.fetch = realFetch;
      Date.now = realNow;
    }
  });

  it("silence check: 20 seconds with no Sola voice, no keys and no result asks our site; caller keys reset it", async () => {
    const { SolaListen } = await import("../cloudflare/sola-listen-worker.js");
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string) => (calls.push(String(u)), new Response(JSON.stringify({ result: null })))) as typeof fetch;
    const realNow = Date.now;
    let t = 2_000_000;
    Date.now = () => t;
    try {
      const d = new SolaListen({});
      d.onMessage(JSON.stringify({ event: "start", start: { customParameters: { hangup: "https://x/hangup", silence: "https://x/silence", solaTrack: "inbound", silenceSec: "20" } } }));
      t += 15_000;
      d.onMessage(JSON.stringify({ event: "media", media: { track: "outbound", payload: tone() } })); // the caller's key tones
      t += 15_000;
      d.tick();
      expect(calls).toEqual([]);
      t += 5_001;
      d.tick();
      expect(calls).toEqual(["https://x/silence"]);
    } finally {
      globalThis.fetch = realFetch;
      Date.now = realNow;
    }
  });
});

describe("deep check Nov 27, item 18: the helper needs its key", () => {
  const SECRET = "test-listen-key-0123456789abcdef";

  it("our site and the Worker make the same key for a try; different tries get different keys", async () => {
    const { listenKey } = await import("@/lib/phonepay-watch");
    const { tryKey } = await import("../cloudflare/sola-listen-worker.js");
    const k = listenKey(7, { SOLA_LISTEN_KEY: SECRET });
    expect(k).toMatch(/^[0-9a-f]{32}$/);
    expect(await tryKey(SECRET, "7")).toBe(k);
    expect(listenKey(8, { SOLA_LISTEN_KEY: SECRET })).not.toBe(k);
    expect(listenKey(7, {})).toBeNull();
    expect(listenKey(7, { SOLA_LISTEN_KEY: "short" })).toBeNull();
  });

  it("P1 item 3: the Worker asks our site whether a key is good (no key kept in Cloudflare); refused when our site says no or does not answer", async () => {
    const worker = (await import("../cloudflare/sola-listen-worker.js")).default;
    const { currentTryKey, verifyListenKey } = await import("@/lib/sola-listen-key");
    const good = (await currentTryKey(7))!;
    const asked: string[] = [];
    // our site, as the route answers it (do=key)
    const site = async (u: string) => {
      asked.push(String(u));
      const q = new URL(String(u)).searchParams;
      return Response.json({ ok: await verifyListenKey(Number(q.get("a")), q.get("k")) });
    };
    const env = { SITE_URL: "https://hupupattractions.com", LISTEN: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ listening: true }) }) } };
    const realFetch = globalThis.fetch;
    globalThis.fetch = site as unknown as typeof fetch;
    try {
      const post = (path: string, e: unknown = env) => worker.fetch(new Request(`https://h${path}`, { method: "POST" }), e);
      expect((await post(`/result/7/${good}`)).status).toBe(200);
      expect(asked[0]).toBe(`https://hupupattractions.com/api/voice-watch/sola-listen?a=7&do=key&k=${good}`);
      expect((await post(`/result/7/${"a".repeat(32)}`)).status).toBe(403);
      expect((await post(`/result/8/${good}`)).status).toBe(403); // a key for another try
      expect((await post(`/stream/7/${"0".repeat(32)}`)).status).toBe(403);
      expect((await post(`/result/9/${(await currentTryKey(9))!}`, { ...env, SITE_URL: undefined })).status).toBe(403); // no site: closed
      expect((await post(`/result/7`)).status).toBe(200); // the old keyless address is not a stream or result at all
      expect(await (await post(`/result/7`)).text()).toBe("Hup Up Attractions");
      globalThis.fetch = (async () => {
        throw new Error("down");
      }) as unknown as typeof fetch;
      expect((await post(`/result/10/${(await currentTryKey(10))!}`)).status).toBe(403); // our site did not answer
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("tellHelper sends the key, and without SOLA_LISTEN_KEY never calls the helper (the watcher's own timing is used)", async () => {
    const { tellHelper, listenKey } = await import("@/lib/phonepay-watch");
    const urls: string[] = [];
    const fetcher = (async (u: string) => (urls.push(String(u)), Response.json({ listening: true }))) as unknown as typeof fetch;
    expect(await tellHelper(7, fetcher, {})).toBe(false);
    expect(urls).toEqual([]);
    expect(await tellHelper(7, fetcher, { SOLA_LISTEN_KEY: SECRET })).toBe(true);
    expect(urls).toEqual([`https://hupup-sola-listen.hupup-attractions.workers.dev/result/7/${listenKey(7, { SOLA_LISTEN_KEY: SECRET })}`]);
  });
});

describe("P1 item 3 (Dec 3, 2026): the helper key changes by itself every 45 days, with no downtime", () => {
  it("the current key is good; after a change the old one stays good for 2 hours, then not; the new one is good", async () => {
    const k = await import("@/lib/sola-listen-key");
    const before = (await k.currentTryKey(21))!;
    expect(await k.verifyListenKey(21, before)).toBe(true);
    expect(await k.verifyListenKey(22, before)).toBe(false);
    expect(await k.verifyListenKey(21, null)).toBe(false);
    expect(await k.verifyListenKey(21, "not-hex")).toBe(false);
    const now = Date.now();
    const r = await k.changeListenKey({ userId: null, name: "the Owner" }, "button", now);
    expect(r.ok).toBe(true);
    const after = (await k.currentTryKey(21))!;
    expect(after).not.toBe(before);
    expect(await k.verifyListenKey(21, after, now)).toBe(true);
    expect(await k.verifyListenKey(21, before, now + 60_000)).toBe(true); // calls already on the line keep working
    expect(await k.verifyListenKey(21, before, now + k.OLD_KEY_GRACE_MS + 1)).toBe(false);
    const audit = await db.select().from(schema.auditLog).where((await import("drizzle-orm")).eq(schema.auditLog.action, "settings.sola_listen_key_changed"));
    expect(audit.length).toBeGreaterThan(0);
  });

  it("audit: two changes within 2 hours keep both older keys working for their grace time; an old saved single key still works", async () => {
    const k = await import("@/lib/sola-listen-key");
    const now = Date.now();
    const k0 = (await k.currentTryKey(31))!;
    await k.changeListenKey({ userId: null, name: "the Owner" }, "button", now);
    const k1 = (await k.currentTryKey(31))!;
    await k.changeListenKey({ userId: null, name: "the Owner" }, "button", now + 60_000);
    const k2 = (await k.currentTryKey(31))!;
    for (const key of [k0, k1, k2]) expect(await k.verifyListenKey(31, key, now + 120_000)).toBe(true);
    expect(await k.verifyListenKey(31, k0, now + k.OLD_KEY_GRACE_MS + 1)).toBe(false);
    expect(await k.verifyListenKey(31, k1, now + k.OLD_KEY_GRACE_MS + 1)).toBe(true); // its own grace runs from the second change
    // the state as saved before this audit (one older key, not a list) is still read
    const { sql } = await import("drizzle-orm");
    const st = await k.keyState();
    const old = (st.previous as { version: string; until: number }[])[0];
    await db.execute(sql`UPDATE app_settings SET value = ${JSON.stringify({ ...st, previous: old })}::jsonb WHERE key = 'sola-listen-key-state'`);
    expect(await k.verifyListenKey(31, k1, now + 120_000)).toBe(true);
  });

  it("audit: the hours the old key still works are an Admin choice (2 to start, 1 to 24), used by the timer and the button", async () => {
    const k = await import("@/lib/sola-listen-key");
    expect(k.graceMs({})).toBe(2 * 3600_000);
    expect(k.graceMs({ solaListenKeyGraceHours: "0" })).toBe(2 * 3600_000);
    expect(k.graceMs({ solaListenKeyGraceHours: "6" })).toBe(6 * 3600_000);
    const st = await k.keyState();
    const k0 = (await k.currentTryKey(41))!;
    const at = st.since + 45 * 86_400_000;
    expect(await k.rotateListenKeyIfDue({ solaListenKeyGraceHours: "6" }, at)).toBe(true);
    expect(await k.verifyListenKey(41, k0, at + 5 * 3600_000)).toBe(true);
    expect(await k.verifyListenKey(41, k0, at + 6 * 3600_000 + 1)).toBe(false);
    expect((await k.changeListenKey({ userId: null, name: "the Owner" }, "button", Date.now(), 3600_000)).message).toContain("for 1 hour.");
    const page = readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8");
    expect(page).toContain('name="listenKeyGraceHours"');
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8")).toContain('"solaListenKeyGraceHours"');
  });

  it("the timer changes it once it is the Admin days old (45 to start); not before", async () => {
    const k = await import("@/lib/sola-listen-key");
    expect(k.keyDays({})).toBe(45);
    expect(k.keyDays({ solaListenKeyDays: "0" })).toBe(45);
    expect(k.keyDays({ solaListenKeyDays: "30" })).toBe(30);
    const st = await k.keyState();
    expect(await k.rotateListenKeyIfDue({}, st.since + 44 * 86_400_000)).toBe(false);
    expect((await k.keyState()).version).toBe(st.version);
    expect(await k.rotateListenKeyIfDue({}, st.since + 45 * 86_400_000)).toBe(true);
    const next = await k.keyState();
    expect(next.version).not.toBe(st.version);
    expect((next.previous as { version: string }[])[0].version).toBe(st.version);
    const info = await k.keyInfo({ solaListenKeyDays: "10" });
    expect(info.next.getTime() - info.since.getTime()).toBe(10 * 86_400_000);
  });

  it("runs with the regular checks, and the Owner-only button is on the Payments page", () => {
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain("rotateListenKeyIfDue");
    expect(readFileSync("src/lib/cron-schedule.ts", "utf8")).toContain("rotateListenKeyIfDue");
    const act = readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8");
    const fn = act.slice(act.indexOf("export async function changeListenKeyAction"));
    expect(fn.slice(0, 400)).toContain("requireOwner");
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8")).toContain("Change Key Now");
    // the route answers the helper's key question before any other check
    const route = readFileSync("src/app/api/voice-watch/sola-listen/route.ts", "utf8");
    expect(route).toContain('"key"');
    expect(route).toContain("verifyListenKey");
  });
});

describe("deep check 06:00 M38: two callers paying the same amount at once", () => {
  it("found only for a different known phone, not ended, within 15 minutes", async () => {
    const { sameAmountElsewhere } = await import("@/lib/phonepay-watch");
    const t0 = new Date("2026-11-27T15:00:00Z");
    const [me] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAm38a", amountCents: 7777, startedAt: t0, callerPhone: "+18455550301" }).returning();
    expect(await sameAmountElsewhere(me)).toBe(false);
    await db.insert(schema.phonepayAttempts).values({ callSid: "CAm38same", amountCents: 7777, startedAt: t0, callerPhone: "+18455550301" }); // my own earlier try
    expect(await sameAmountElsewhere(me)).toBe(false);
    const [other] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAm38b", amountCents: 7777, startedAt: new Date(t0.getTime() + 60_000), callerPhone: "+18455550302" }).returning();
    expect(await sameAmountElsewhere(me)).toBe(true);
    await db.update(schema.phonepayAttempts).set({ endedAt: new Date() }).where(eq(schema.phonepayAttempts.id, other.id));
    expect(await sameAmountElsewhere(me)).toBe(false);
  });
});

describe("extra check HS1: a declined card on try 1 never cuts try 2 short", () => {
  it("watchDecision: a charge from before the previous try ended is not this try's", () => {
    const t2start = new Date(start.getTime() + 50_000);
    const a2 = { startedAt: t2start, endedAt: null, amountCents: 15000, result: null, notBefore: new Date(start.getTime() + 40_000) };
    const now = new Date(start.getTime() + 60_000);
    // try 1's decline at +30 s (inside the old 60-second window of try 2)
    expect(watchDecision(a2, [txn({ refNum: "D1", approved: false, at: new Date(start.getTime() + 30_000) })], now)).toBe("wait");
    // try 2's own decline at +55 s is still seen
    expect(watchDecision(a2, [txn({ refNum: "D2", approved: false, at: new Date(start.getTime() + 55_000) })], now)).toBe("declined");
    // without a previous try, the 60-second slack stays as before
    expect(watchDecision({ ...a2, notBefore: null }, [txn({ refNum: "D1", approved: false, at: new Date(start.getTime() + 30_000) })], now)).toBe("declined");
  });
  it("runWatchChunk on try 2 of the same call keeps the Sola line up while only try 1's decline is in Sola", async () => {
    const t1 = new Date("2026-11-18T15:10:00Z"); // 10:10:00 New York
    const [one] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAhs1", amountCents: 15000, startedAt: t1, endedAt: new Date(t1.getTime() + 40_000), result: "declined", tryNumber: 1, payLegSid: "CAhs1leg1" }).returning();
    const [two] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAhs1", amountCents: 15000, startedAt: new Date(t1.getTime() + 50_000), tryNumber: 2, payLegSid: "CAhs1leg2" }).returning();
    void one;
    const fetcher = (async (_u: string, init: { body: string }) => {
      const cmd = JSON.parse(init.body).xCommand;
      // try 1's decline at 10:10:30 New York
      const rows = cmd === "Report:Declined" ? [{ xRefNum: "HS1D", xAmount: "150.00", xEnteredDate: "2026-11-18 10:10:30", xInvoice: "8454157585" }] : [];
      return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
    }) as unknown as typeof fetch;
    process.env.SOLA_API_KEY = "test";
    let t = t1.getTime() + 55_000;
    const ended: string[] = [];
    const more = await runWatchChunk(two.id, 10_000, { fetcher, declineWaitMs: 6000, helperOn: false, now: () => new Date(t), sleep: async (ms) => void (t += ms), end: async (x) => void ended.push(x.payLegSid ?? "") });
    expect(more).toBe(true); // still watching: nothing of try 2 in Sola yet
    expect(ended).toEqual([]);
    const [after] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, two.id));
    expect(after.solaSeen).toBeNull();
  });
  it("classifyTry: a wrong-amount charge from before the previous try ended is not voided again", () => {
    const want = { amountCents: 15000, from: new Date(start.getTime() + 50_000), to: new Date(start.getTime() + 90_000), notBefore: new Date(start.getTime() + 40_000) };
    const old = txn({ refNum: "W1", amountCents: 999, at: new Date(start.getTime() + 25_000) });
    expect(classifyTry([old], want, new Set()).kind).toBe("none");
    expect(classifyTry([old], { ...want, notBefore: null }, new Set()).kind).toBe("wrong_amount");
  });
});
