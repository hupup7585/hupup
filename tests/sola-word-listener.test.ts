import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Sola word listener (Problem 1, late phone charge; Abraham approved the design Dec 3, 2026, 7:58 PM ET; Admin switch
 * solaWordsOn, Off by default). The helper (cloudflare/sola-listen-worker.js) on a test clock with fake audio frames;
 * our site with a fake Sola (reports only; voids counted, never real) and a fake Google Speech-to-Text; the in-memory
 * test database. No real card, charge, void, refund, text or email.
 */
const h = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<unknown>) => void h.later.push(fn) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { heardFor, parseSolaWords, runHeardChecks, solaHeard, solaWordLists, solaWordsSegment, spokenDigits } from "@/lib/sola-words";
import { startSolaListen } from "@/lib/phonepay-watch";

/* ---------------- the helper (Cloudflare Worker) ---------------- */

// mu-law encoder (G.711) for test frames
function toUlaw(sample: number): number {
  const BIAS = 0x84;
  let s = Math.max(-32635, Math.min(32635, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (s < 0) s = -s;
  s += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; mask >>= 1) exp--;
  const mant = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}
let phase = 0;
/** 20 ms of audio (160 samples) made of the given tones (Hz), as Twilio sends it (base64 mu-law). */
const frame = (freqs: number[], amp = 6000) => {
  const bytes: number[] = [];
  for (let i = 0; i < 160; i++, phase++) bytes.push(toUlaw(freqs.reduce((n, f) => n + amp * Math.sin((2 * Math.PI * f * phase) / 8000), 0)));
  return btoa(String.fromCharCode(...bytes));
};
const voice = () => frame([220, 440, 660, 1100, 2200], 2500); // speech-like: energy spread over many notes
const keyTone = () => frame([770, 1336], 7000); // key 5
const quiet = () => btoa(String.fromCharCode(...Array.from({ length: 160 }, () => 0xff)));

type Sent = { url: string; body: Record<string, unknown> | null };
async function helper(opts: { words?: boolean; solaTrack?: "inbound" | "outbound"; answers?: ({ word: string | null; digits: string } | null)[] } = {}) {
  const { SolaListen } = await import("../cloudflare/sola-listen-worker.js");
  const sent: Sent[] = [];
  const answers = [...(opts.answers ?? [])];
  let t = 5_000_000;
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  globalThis.fetch = (async (u: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    sent.push({ url: String(u), body });
    if (String(u).includes("do=words")) return new Response(JSON.stringify(answers.shift() ?? { word: null, digits: "" }));
    return new Response("{}");
  }) as typeof fetch;
  Date.now = () => t;
  const d = new SolaListen({});
  const track = opts.solaTrack ?? "outbound";
  const params: Record<string, string> = { hangup: "https://x/?do=hangup", silence: "https://x/?do=silence", solaTrack: track, pauseMs: "500", silenceSec: "60" };
  if (opts.words !== false) Object.assign(params, { words: "1", wordsUrl: "https://x/?do=words", heard: "https://x/?do=heard", refPauseMs: "1000", refWaitSec: "15" });
  d.onMessage(JSON.stringify({ event: "start", start: { customParameters: params } }));
  const other = track === "outbound" ? "inbound" : "outbound";
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  /** n frames of 20 ms on one side, with a tick every 100 ms */
  const play = async (side: "sola" | "caller", make: () => string, ms: number) => {
    for (let i = 0; i < ms / 20; i++) {
      t += 20;
      d.onMessage(JSON.stringify({ event: "media", media: { track: side === "sola" ? track : other, payload: make() } }));
      if (i % 5 === 4) d.tick();
      await settle();
    }
  };
  const done = () => {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    d.stop();
  };
  return { d, sent, play, settle, done, words: () => sent.filter((s) => s.url.includes("do=words")), heard: () => sent.filter((s) => s.url.includes("do=heard")) };
}

describe("the helper: Sola's side only, words acted on, today's way kept", () => {
  it("approved + reference number: hangs up only after Sola's pause after the number (not while Sola reads it)", async () => {
    const x = await helper({ answers: [{ word: "approved", digits: "" }, { word: null, digits: "40123" }, { word: null, digits: "987" }] });
    try {
      await x.play("sola", voice, 600); // "Your transaction was approved."
      await x.play("sola", quiet, 600);
      expect(x.words()).toHaveLength(1);
      expect(x.heard()).toHaveLength(0); // approved, but no number yet: Sola is not cut off
      await x.play("sola", voice, 800); // "Reference number 4 0 1 2 3"
      await x.play("sola", quiet, 600); // a short breath inside the number
      expect(x.heard()).toHaveLength(0); // 0.6 s < the 1 s pause after the number
      await x.play("sola", voice, 500); // "9 8 7"
      await x.play("sola", quiet, 1400);
      expect(x.words()).toHaveLength(3);
      expect(x.heard()).toEqual([{ url: "https://x/?do=heard", body: { word: "approved", ref: "40123987" } }]);
      // every stretch sent is Sola's side only, as audio: never the caller's
      for (const w of x.words()) expect(typeof w.body?.audio).toBe("string");
    } finally {
      x.done();
    }
  });

  it("declined: our site is told at once, before Sola goes on to offer a new card entry", async () => {
    const x = await helper({ answers: [{ word: "declined", digits: "" }] });
    try {
      await x.play("sola", voice, 600); // "Your card was declined."
      await x.play("sola", quiet, 600);
      expect(x.heard()).toEqual([{ url: "https://x/?do=heard", body: { word: "declined" } }]);
      await x.play("sola", voice, 1000); // "To enter another card, press 1" (already hung up on our side)
      expect(x.words()).toHaveLength(1); // nothing more is sent
    } finally {
      x.done();
    }
  });

  it('the caller saying "approved" on their side is never sent or heard', async () => {
    const x = await helper({ answers: [{ word: "approved", digits: "55555" }] });
    try {
      await x.play("caller", voice, 1500);
      await x.play("caller", quiet, 1500);
      expect(x.words()).toHaveLength(0);
      expect(x.heard()).toHaveLength(0);
    } finally {
      x.done();
    }
  });

  it("key tones: a stretch with key tones on Sola's side, or a key pressed during it, is never sent", async () => {
    const x = await helper();
    try {
      await x.play("sola", keyTone, 200);
      await x.play("sola", quiet, 700);
      expect(x.words()).toHaveLength(0);
      await x.play("sola", voice, 300);
      x.d.onMessage(JSON.stringify({ event: "dtmf", dtmf: { digit: "4" } }));
      await x.play("sola", voice, 300);
      await x.play("sola", quiet, 700);
      expect(x.words()).toHaveLength(0);
      await x.play("sola", voice, 600); // plain talking afterwards is sent
      await x.play("sola", quiet, 700);
      expect(x.words()).toHaveLength(1);
    } finally {
      x.done();
    }
  });

  it("unclear words: nothing is told; today's way (Sola's record, then the end of Sola's sentence) still hangs up", async () => {
    const x = await helper({ answers: [{ word: null, digits: "" }] });
    try {
      await x.play("sola", voice, 600);
      await x.play("sola", quiet, 600);
      expect(x.heard()).toHaveLength(0);
      x.d.resultAt = Date.now(); // our site: Sola's record shows the result
      await x.play("sola", quiet, 800);
      expect(x.sent.filter((s) => s.url.includes("do=hangup"))).toHaveLength(1);
    } finally {
      x.done();
    }
  });

  it("approved but no reference number in time: the listener gives up and leaves it to today's way", async () => {
    const x = await helper({ answers: [{ word: "approved", digits: "" }] });
    try {
      await x.play("sola", voice, 600);
      await x.play("sola", quiet, 16_000);
      expect(x.heard()).toHaveLength(0);
      expect(x.d.wordsDone).toBe(true);
    } finally {
      x.done();
    }
  });

  it("switch Off (no words in the start message): nothing is ever sent for words; the stream is today's", async () => {
    const x = await helper({ words: false });
    try {
      await x.play("sola", voice, 1000);
      await x.play("sola", quiet, 1000);
      expect(x.sent).toHaveLength(0);
    } finally {
      x.done();
    }
    const twilio = (await import("twilio")).default;
    const off = new twilio.twiml.VoiceResponse();
    await startSolaListen(off as never, 7, "outbound", {});
    expect(off.toString()).not.toContain('name="words"');
    const onR = new twilio.twiml.VoiceResponse();
    await startSolaListen(onR as never, 7, "outbound", { solaWordsOn: true });
    expect(onR.toString()).toContain('<Parameter name="words" value="1"/>');
    expect(onR.toString()).toContain("do=words");
    expect(onR.toString()).toContain("do=heard");
    expect(onR.toString()).toContain('<Parameter name="refPauseMs" value="1000"/>');
  });
});

/* ---------------- our site ---------------- */

describe("the words: approved, declined, the reference number; never a card number", () => {
  const L = solaWordLists({});
  it("reads Sola's result and the number after 'reference'", () => {
    expect(parseSolaWords("Your transaction has been approved", L)).toEqual({ word: "approved", digits: "" });
    expect(parseSolaWords("approved reference number 4 0 1 2 3 9 8 7", L)).toEqual({ word: "approved", digits: "40123987" });
    expect(parseSolaWords("reference number four oh one two", L, true)).toEqual({ word: null, digits: "4012" });
    expect(parseSolaWords("9 8 7", L, true)).toEqual({ word: null, digits: "987" });
    expect(parseSolaWords("the amount is 125 dollars", L)).toEqual({ word: null, digits: "" });
    expect(parseSolaWords("Your card was declined", L).word).toBe("declined");
    expect(parseSolaWords("transaction not approved", L).word).toBe("declined");
    expect(parseSolaWords("transaction denied please try again", L).word).toBe("declined");
    expect(spokenDigits("one two three")).toBe("123");
  });
  it("a run of 13 or more digits (could be a card number) counts for nothing", () => {
    expect(parseSolaWords("approved 4111 1111 1111 1111", L)).toEqual({ word: null, digits: "" });
    expect(parseSolaWords("approved reference four one one one one one one one one one one one one one", L)).toEqual({ word: null, digits: "" });
  });
});

const PHONE = "+18455550188";
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let charges: { ref: string; cents: number }[] = [];
let voids: string[] = [];
let google: { transcript: string } | "fail" = { transcript: "" };
const fetcher = (async (u: string, init?: RequestInit) => {
  if (String(u).startsWith("https://speech.googleapis.com/")) {
    if (google === "fail") return new Response("no", { status: 500 });
    return new Response(JSON.stringify({ results: [{ alternatives: [{ transcript: google.transcript }] }] }));
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string; xRefNum?: string };
  if (body.xCommand === "cc:void") return (voids.push(String(body.xRefNum)), new Response(JSON.stringify({ xResult: "A" })));
  if (!String(body.xCommand).startsWith("Report:")) throw new Error(`the fake Sola refuses ${body.xCommand}`);
  const rows = charges.map((c) => ({ xRefNum: c.ref, xAmount: (c.cents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 10_000)), xInvoice: "8455550188", xMaskedCardNumber: "4xxxxxxxxxxx4242" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: body.xCommand === "Report:Declined" ? [] : rows }));
}) as unknown as typeof fetch;

let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://preview.example";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.GOOGLE_STT_API_KEY = "test-key";
  process.env.AUTH_SECRET = "test-secret";
  globalThis.fetch = fetcher;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 15000, quantity: 20, active: true }).returning())[0].id;
});
afterEach(async () => {
  h.later = [];
  charges = [];
  voids = [];
  google = { transcript: "" };
  globalThis.fetch = fetcher;
  for (const k of ["solaWordsOn", "solaListenOn", "solaWaitBeforeDeclineOn"]) await saveSetting(k as never, false as never);
});
const wordsOn = async () => {
  await saveSetting("solaListenOn" as never, true as never);
  await saveSetting("solaWordsOn" as never, true as never);
};

let day = 1;
let cents = 21000;
async function caller() {
  const sid = `CAwords${day}`;
  cents += 1;
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-07-${String(day++).padStart(2, "0")}`, channel: "PHONE", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.orders).set({ totalCents: cents, subtotalCents: cents }).where(eq(schema.orders.id, r.orderId));
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: PHONE, orderId: r.orderId, data: {}, status: "in_progress" } as never).catch(() => undefined);
  await db.update(schema.phonepayAttempts).set({ startedAt: new Date(Date.now() - 5 * 3600_000), endedAt: new Date(Date.now() - 5 * 3600_000) });
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: r.orderId, callSid: sid, tryNumber: 1, amountCents: cents, startedAt: new Date(Date.now() - 60_000), callerPhone: PHONE, bridgedAt: new Date(Date.now() - 50_000) }).returning();
  const call = (action: string, q: string, body: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: PHONE });
  return { sid, o: r.orderId, a: a.id, cents, call };
}
const order = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];
const attempt = async (a: number) => (await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a)))[0];
const ended: string[] = [];
const end = async (x: { callSid: string }) => void ended.push(x.callSid);

describe("the switch", () => {
  it("Off by default, Owner-only page (/admin/phone/phonepay), Payments group; today's settings untouched", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.solaWordsOn).toBe(false);
    expect(d.solaListenOn).toBe(false);
    expect(d.solaWordsRefPauseMs).toBe("1000");
    expect(configDef("solaWordsOn")).toMatchObject({ group: "Payments", type: "bool" });
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/actions.ts", "utf8")).toContain('requireOwner("/admin/phone/phonepay")');
    expect(readFileSync("src/app/admin/(app)/phone/phonepay/page.tsx", "utf8")).toContain('name="wordsOn"');
  });
});

describe("one stretch of Sola's side: words through Google (fake), nothing kept", () => {
  it("On: the result word and digits; Off, a closed try, bad audio or Google failing: nothing", async () => {
    const c = await caller();
    google = { transcript: "approved reference number 1 2 3 4 5 6" };
    const audio = btoa("x".repeat(4000));
    expect(await solaWordsSegment(c.a, { audio }, { fetcher })).toEqual({ word: null, digits: "" }); // Off
    await wordsOn();
    expect(await solaWordsSegment(c.a, { audio }, { fetcher })).toEqual({ word: "approved", digits: "123456" });
    expect(await solaWordsSegment(c.a, { audio: "not audio!" }, { fetcher })).toEqual({ word: null, digits: "" });
    google = "fail";
    expect(await solaWordsSegment(c.a, { audio }, { fetcher })).toEqual({ word: null, digits: "" });
    expect(readFileSync("src/lib/sola-words.ts", "utf8")).not.toMatch(/console\.\w+\([^)]*text/); // the words are never logged
  });
});

describe("approved + reference number: hang up after the number, our approved line, the number saved", () => {
  it("not in Sola's report yet: paid on the heard number; the safety check later emails the Owner if Sola never shows it; never a void", async () => {
    await wordsOn();
    const c = await caller();
    ended.length = 0;
    expect(await solaHeard(c.a, { word: "approved" }, { end })).toEqual({ hungUp: false }); // no number: not acted on
    expect(await solaHeard(c.a, { word: "approved", ref: "40123987" }, { end })).toEqual({ hungUp: true });
    expect(ended).toEqual([c.sid]); // the Sola call hung up right after the number
    expect(await solaHeard(c.a, { word: "declined" }, { end })).toEqual({ hungUp: false }); // once only
    expect(await heardFor(c.a)).toMatchObject({ word: "approved", ref: "40123987" });
    const xml = await c.call("phonepay-done", `o=${c.o}&a=${c.a}&ls=1`, { DialCallStatus: "completed" });
    expect(redirect(xml)).toBe(`pay-approved?o=${c.o}`);
    expect(xml).not.toContain("40123987"); // the number is not repeated on our line
    const a = await attempt(c.a);
    expect(a.result).toBe("paid");
    expect(a.solaRef).toBe("40123987");
    expect((await order(c.o)).paidCents).toBe(c.cents);
    const audit = (await db.execute(sql`SELECT after FROM audit_log WHERE action = 'order.sola_heard' AND entity_id = ${String(c.o)}`)).rows;
    expect(audit).toHaveLength(1);
    // the safety check: inside the window nothing yet; after it, Sola still without the number = the Owner emailed
    const mails: string[] = [];
    const mail = async (s: string) => void mails.push(s);
    expect(await runHeardChecks({ fetcher, mail })).toEqual({ matched: 0, emailed: 0 });
    expect(await runHeardChecks({ fetcher, mail, now: new Date(Date.now() + 16 * 60_000) })).toEqual({ matched: 0, emailed: 1 });
    expect(mails[0]).toContain("not found in Sola");
    expect(await runHeardChecks({ fetcher, mail, now: new Date(Date.now() + 30 * 60_000) })).toEqual({ matched: 0, emailed: 0 }); // once
    expect(voids).toEqual([]);
  });

  it("reference number heard with a different amount in Sola's report: the Owner is emailed, nothing voided", async () => {
    await wordsOn();
    const c = await caller();
    await solaHeard(c.a, { word: "approved", ref: "777001" }, { end });
    expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}&ls=1`, { DialCallStatus: "completed" }))).toBe(`pay-approved?o=${c.o}`);
    charges = [{ ref: "777001", cents: c.cents + 500 }];
    const mails: string[] = [];
    expect(await runHeardChecks({ fetcher, mail: async (s) => void mails.push(s) })).toEqual({ matched: 0, emailed: 1 });
    expect(mails[0]).toContain("does not match");
    expect(voids).toEqual([]);
  });

  it("Sola's report shows the heard number and amount: matched, no email", async () => {
    await wordsOn();
    const c = await caller();
    await solaHeard(c.a, { word: "approved", ref: "777002" }, { end });
    await c.call("phonepay-done", `o=${c.o}&a=${c.a}&ls=1`, { DialCallStatus: "completed" });
    charges = [{ ref: "777002", cents: c.cents }];
    expect(await runHeardChecks({ fetcher, mail: async () => undefined })).toEqual({ matched: 1, emailed: 0 });
  });

  it("Sola's report already shows the charge: today's paid path (the report's own number), approved line", async () => {
    await wordsOn();
    const c = await caller();
    charges = [{ ref: "888003", cents: c.cents }];
    await solaHeard(c.a, { word: "approved", ref: "888003" }, { end });
    expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}&ls=1`, { DialCallStatus: "completed" }))).toBe(`pay-approved?o=${c.o}`);
    expect((await attempt(c.a)).solaRef).toBe("888003");
  });
});

describe("declined: hang up at once, today's decline flow", () => {
  it("the retry line straight away (no wait for Sola even with Wait for Sola on); the try recorded declined", async () => {
    await wordsOn();
    await saveSetting("solaWaitBeforeDeclineOn" as never, true as never);
    const c = await caller();
    ended.length = 0;
    expect(await solaHeard(c.a, { word: "declined" }, { end })).toEqual({ hungUp: true });
    expect(ended).toEqual([c.sid]);
    expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}&ls=1`, { DialCallStatus: "completed" }))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    expect((await attempt(c.a)).result).toBe("declined");
    expect(h.later).toHaveLength(0);
  });
});

describe("switch Off: today's behavior unchanged", () => {
  it("a heard result is not acted on, the helper's calls do nothing, and the call goes as today", async () => {
    const c = await caller();
    ended.length = 0;
    expect(await solaHeard(c.a, { word: "approved", ref: "123456" }, { end })).toEqual({ hungUp: false });
    expect(ended).toEqual([]);
    expect(await heardFor(c.a)).toBeNull();
    expect(redirect(await c.call("phonepay-done", `o=${c.o}&a=${c.a}`, { DialCallStatus: "completed" }))).toBe(`phonepay-retry?o=${c.o}&n=1`);
    expect((await attempt(c.a)).result).toBe("declined");
    // an earlier heard result left behind while Off is not used either
    const c2 = await caller();
    await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${`sola-heard:${c2.a}`}, ${JSON.stringify({ word: "approved", ref: "123456", at: new Date().toISOString() })}::jsonb, now())`);
    expect(redirect(await c2.call("phonepay-done", `o=${c2.o}&a=${c2.a}`, { DialCallStatus: "completed" }))).toBe(`phonepay-retry?o=${c2.o}&n=1`);
    expect((await order(c2.o)).paidCents).toBe(0);
  });

  it("the old way stays in the code: the loudness end, Sola's record check, and the wait for Sola", () => {
    const w = readFileSync("cloudflare/sola-listen-worker.js", "utf8");
    expect(w).toContain('if (url.pathname.startsWith("/result/"))');
    expect(w).toContain("this.call(this.urls.hangup)");
    expect(w).toContain("this.call(this.urls.silence)");
    const f = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(f).toContain('return back(vr, "pay-wait", { o, a, n: attempt?.tryNumber ?? n });');
  });
});
