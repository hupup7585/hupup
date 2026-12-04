import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Google Speech-to-Text option (Abraham, Thursday, Dec 3, 2026, 8:34 PM ET). Simulated calls through the real hotline
   steps: every speaking step on Twilio (today, the default), on Google, and on Google, Then Twilio across the free-minute
   limit; Google error, timeout and empty-words fallback to Twilio's words; the minute counter and its monthly reset;
   the Admin choice taking effect on the next call. In-memory database; Twilio and Google are stand-ins (nothing is
   called, nothing is sent). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAgoogle0000000001", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  stops: [] as string[],
  // what the stand-in relay does when a stream is stopped: deliver audio (loud or quiet) or nothing (a timeout)
  relay: "loud" as "loud" | "quiet" | "none",
  google: { status: 200, words: "forest road" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: (sid: string) => ({
      streams: (name: string) => ({
        update: async () => {
          h.stops.push(name);
          if (h.relay === "none") return;
          // the relay sends the step's audio once (2 seconds: loud = the caller spoke, quiet = silence)
          const se = await import("@/lib/speech-engine");
          const audio = Buffer.alloc(16000, h.relay === "loud" ? 0x10 : 0xff);
          await se.receiveStreamAudio({ callSid: sid, name, token: se.streamToken(sid, name), hints: "Forest Road, Garfield Road", audio });
        },
      }),
    }),
  }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { CHOICE_INFO } from "@/lib/choice-info";
import * as se from "@/lib/speech-engine";

const SID = "CAgoogle0000000001";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550199" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const streamOf = (xml: string) => xml.match(/<Stream [^>]*name="(g[a-z0-9]+)"/)?.[1];
const fallbacks = async () => (await db.select().from(schema.auditLog)).filter((r) => r.action === "phone.speech_fallback");
const mode = (m: string) => saveSetting("speechRecognition" as never, m as never, null, "test");
const fakeGoogle = vi.fn(async (_u: unknown, init?: { body?: string }) => {
  void init;
  if (h.google.status !== 200) return new Response("no", { status: h.google.status });
  return new Response(JSON.stringify(h.google.words ? { results: [{ alternatives: [{ transcript: h.google.words }] }] } : {}), { status: 200 });
});

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.directoryEntries).values([{ lastName: "Test", house: "1", street: "FOREST RD", town: "Chester", zip: "10918" }]);
  // a cart, as in a real booking call (the speaking steps are inside a booking)
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (r.ok) h.session.orderId = r.orderId;
});
beforeEach(async () => {
  process.env.GOOGLE_STT_API_KEY = "test-key";
  process.env.STT_STREAM_URL = "wss://stt.example/stt";
  process.env.TWILIO_AUTH_TOKEN = "test-auth-token-for-hmac";
  vi.stubGlobal("fetch", fakeGoogle);
  h.session.data = { name: "Sara Klein", house: "12", zip: "10918" };
  h.stops = [];
  h.relay = "loud";
  h.google = { status: 200, words: "forest road" };
  await saveSetting("googleSpeechTimeoutSeconds" as never, "1" as never, null, "test");
  await mode("twilio");
});
afterEach(() => vi.unstubAllGlobals());

describe("Admin", () => {
  it("Twilio (today) is the default; three choices with labels; free minutes 60; wait 3 seconds", () => {
    expect(SETTING_DEFAULTS.speechRecognition).toBe("twilio");
    expect(SETTING_DEFAULTS.googleSpeechFreeMinutes).toBe("60");
    expect(SETTING_DEFAULTS.googleSpeechTimeoutSeconds).toBe("3");
    expect(se.speechMode(SETTING_DEFAULTS as never)).toBe("twilio");
    expect(se.googleTimeoutMs(SETTING_DEFAULTS as never)).toBe(3000);
    expect(Object.keys((CHOICE_INFO as Record<string, Record<string, unknown>>).speechRecognition)).toEqual(["twilio", "google", "google_then_twilio"]);
    expect(validateConfig(configDef("speechRecognition")!, "google_then_twilio")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("speechRecognition")!, "azure")).toMatchObject({ ok: false });
  });
  it("Phone Settings shows the choice and this month's Google minutes", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    expect(page).toContain("data-google-minutes");
    expect(page).toContain("se.googleSecondsThisMonth()");
  });
});

describe("every speaking step", () => {
  const steps: [string, string][] = [
    ["ask", "f=name"],
    ["ask", "f=street"],
    ["ask", "f=unit"],
    ["ask", "f=directions"],
    ["ask", "f=address"],
    ["ask", "f=email"],
  ];
  it("Twilio (today): no stream, the gather exactly as before", async () => {
    for (const [a, q] of steps) {
      const xml = await call(a, {}, q);
      expect(xml).toContain('input="speech dtmf"');
      expect(xml).not.toContain("<Stream");
      expect(xml).not.toContain("gs=");
    }
  });
  it("Google: the caller's side streams for that step only, before the same gather (same words, same tone)", async () => {
    for (const [a, q] of steps) {
      const before = await call(a, {}, q);
      await mode("google");
      const xml = await call(a, {}, q);
      await mode("twilio");
      expect(xml).toMatch(/<Start><Stream url="wss:\/\/stt\.example\/stt" track="inbound_track" name="g[a-z0-9]+">/);
      expect(xml.indexOf("<Start>")).toBeLessThan(xml.indexOf("<Gather"));
      expect(xml).toContain('<Parameter name="back" value="https://hupup.example/api/voice-stt-audio"/>');
      expect(xml).toMatch(/action="[^"]*gs=g[a-z0-9]+"/);
      // nothing else changes: the same lines and tone
      const words = (x: string) => [...x.matchAll(/<(Say|Play)[^>]*>([^<]+)</g)].map((m) => m[2]);
      expect(words(xml)).toEqual(words(before));
    }
  });
  it("Google: the answer uses Google's words (Twilio heard nothing here, Google heard the street)", async () => {
    await mode("google");
    const name = streamOf(await call("ask", {}, "f=street"))!;
    expect(redirect(await call("heard", { SpeechResult: "" }, `f=street&gs=${name}`))).toBe("addr-street-rb?m=v");
    expect(h.stops).toEqual([name]);
    expect(fakeGoogle).toHaveBeenCalled();
    const body = JSON.parse(String(fakeGoogle.mock.calls.at(-1)![1]!.body));
    expect(body.config).toMatchObject({ encoding: "MULAW", sampleRateHertz: 8000, model: "phone_call", useEnhanced: true, speechContexts: [{ phrases: ["Forest Road", "Garfield Road"] }] });
    expect(JSON.stringify(body)).not.toMatch(/logging|dataLogging/i);
    // the words are not kept once read; only the seconds stay for the count
    const [row] = (await db.select().from(schema.spokenAnswers)).filter((r) => r.field === `gstream:${name}`);
    expect(row.text).toBeNull();
    expect(row.durationSec).toBe(2);
    expect(await fallbacks()).toHaveLength(0);
  });
  it("the catalog email letters (when its own recorded typing is not on) and every other speech gather go the same way", async () => {
    delete process.env.GOOGLE_TTS_API_KEY; // the separate recorded typing (speech-to-text read-back) is not active here
    const before = await call("catalog-part", {}, "part=local");
    expect(before).toContain('input="speech dtmf"');
    expect(before).not.toContain("<Stream");
    await mode("google");
    const xml = await call("catalog-part", {}, "part=local");
    expect(xml).toMatch(/<Start><Stream [^>]*track="inbound_track"/);
    expect(xml).toMatch(/action="[^"]*catalog-said[^"]*gs=g[a-z0-9]+"/);
    // one place adds the stream: every gather with speech in it (the name, street, unit, directions, address, email,
    // catalog letters and the hall name steps all use it)
    const { readFileSync } = await import("node:fs");
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain('if (speechEngine === "google" && attrs?.action && [attrs.input].flat().some((i) => String(i).includes("speech"))) {');
    expect(flow.match(/input: (opts\.dtmf \? )?\["speech"/g)?.length).toBe(2); // speech() and the catalog letters
  });

  it("pound ends a spoken answer: Google's words are used (Twilio's partial words were the only ones before)", async () => {
    await mode("google");
    const name = streamOf(await call("ask", {}, "f=street"))!;
    expect(redirect(await call("heard", { Digits: "#" }, `f=street&gs=${name}`))).toBe("addr-street-rb?m=v");
  });

  it("a step that repeats without its answer: the old stream is stopped and never typed up (no build-up, no cost)", async () => {
    await mode("google");
    h.session.data = { ...h.session.data, sttOpen: [] };
    const first = streamOf(await call("ask", {}, "f=street"))!;
    const googleBefore = fakeGoogle.mock.calls.length;
    const second = streamOf(await call("ask", {}, "f=street&n=1"))!; // the step again, the first answer never came
    expect(h.stops).toEqual([first]);
    const [row] = (await db.select().from(schema.spokenAnswers)).filter((r) => r.field === `gstream:${first}`);
    expect(row).toMatchObject({ status: "skipped", durationSec: 0 });
    expect(fakeGoogle.mock.calls.length).toBe(googleBefore); // the relay's late audio for it is not sent to Google
    expect(h.session.data.sttOpen).toEqual([second]);
    expect(redirect(await call("heard", { SpeechResult: "" }, `f=street&gs=${second}`))).toBe("addr-street-rb?m=v");
    expect(h.session.data.sttOpen).toEqual([]);
  });

  it("a key ends the step: the stream stops and the key works as today", async () => {
    await mode("google");
    const name = streamOf(await call("ask", {}, "f=street"))!;
    expect(redirect(await call("heard", { Digits: "*" }, `f=street&gs=${name}`))).toBe("addr-street");
    expect(h.stops).toEqual([name]);
  });
});

describe("fallback to Twilio's words (no extra prompt, logged with the call SID)", () => {
  it("Google error", async () => {
    await mode("google");
    h.google = { status: 500, words: "" };
    const name = streamOf(await call("ask", {}, "f=street"))!;
    const xml = await call("heard", { SpeechResult: "forest road" }, `f=street&gs=${name}`);
    expect(redirect(xml)).toBe("addr-street-rb?m=v");
    expect((await fallbacks()).at(-1)).toMatchObject({ entityId: SID, after: { reason: "error", stream: name } });
  });
  it("timeout: nothing in time", async () => {
    await mode("google");
    h.relay = "none";
    const name = streamOf(await call("ask", {}, "f=street"))!;
    const t0 = Date.now();
    expect(redirect(await call("heard", { SpeechResult: "forest road" }, `f=street&gs=${name}`))).toBe("addr-street-rb?m=v");
    expect(Date.now() - t0).toBeLessThan(2500); // the Admin wait (1 second here), never longer
    expect((await fallbacks()).at(-1)).toMatchObject({ entityId: SID, after: { reason: "timeout" } });
  });
  it("empty words while the caller was heard", async () => {
    await mode("google");
    h.google = { status: 200, words: "" };
    const name = streamOf(await call("ask", {}, "f=street"))!;
    expect(redirect(await call("heard", { SpeechResult: "forest road" }, `f=street&gs=${name}`))).toBe("addr-street-rb?m=v");
    expect((await fallbacks()).at(-1)).toMatchObject({ after: { reason: "empty" } });
  });
  it("silence is not a fallback: the step's own no-answer path, as today", async () => {
    await mode("google");
    h.relay = "quiet";
    const n = (await fallbacks()).length;
    const name = streamOf(await call("ask", {}, "f=street"))!;
    expect(redirect(await call("heard", { SpeechResult: "" }, `f=street&gs=${name}`))).toBe("ask?f=street&n=1");
    expect(await fallbacks()).toHaveLength(n);
  });
  it("the wait stays inside the step deadline when one is set (never a deadline hang-up)", () => {
    expect(se.googleWaitMs({ googleSpeechTimeoutSeconds: "3" })).toBe(3000);
    expect(se.googleWaitMs({ googleSpeechTimeoutSeconds: "3", phoneStepDeadlineSeconds: 4 })).toBe(2000);
    expect(se.googleWaitMs({ googleSpeechTimeoutSeconds: "8", phoneStepDeadlineSeconds: 2 })).toBe(1000);
    expect(se.googleWaitMs({ googleSpeechTimeoutSeconds: "3", phoneStepDeadlineSeconds: 12 })).toBe(3000);
  });
  it("pickWords (the rule)", () => {
    expect(se.pickWords({ status: "done", text: "Klein", seconds: 2 }, "kline")).toEqual({ text: "Klein", engine: "google", fallback: null });
    expect(se.pickWords({ status: "failed", text: null, seconds: 2 }, "kline").fallback).toBe("error");
    expect(se.pickWords({ status: "missing", text: null, seconds: 0 }, "kline").fallback).toBe("timeout");
    expect(se.pickWords({ status: "done", text: "", seconds: 0 }, "")).toEqual({ text: "", engine: "google", fallback: null });
  });
});

describe("Google, Then Twilio: the free minutes, the count and the monthly reset", () => {
  it("under the limit: Google; over it: Twilio for the rest of the month; last month never counts", async () => {
    await db.delete(schema.spokenAnswers);
    await mode("google_then_twilio");
    await saveSetting("googleSpeechFreeMinutes" as never, "1" as never, null, "test");
    expect(streamOf(await call("ask", {}, "f=name"))).toBeTruthy();
    await db.insert(schema.spokenAnswers).values({ callSid: "CAold", field: "gstream:gold", durationSec: 600, status: "used", createdAt: new Date(Date.now() - 40 * 86_400_000) });
    expect(streamOf(await call("ask", {}, "f=name"))).toBeTruthy(); // last month's 10 minutes: not counted
    await db.insert(schema.spokenAnswers).values({ callSid: "CAnow", field: "gstream:gnow", durationSec: 61, status: "used" });
    expect(await se.googleSecondsThisMonth()).toBe(61);
    expect(streamOf(await call("ask", {}, "f=name"))).toBeUndefined(); // 61 seconds > 1 free minute: Twilio
    await saveSetting("googleSpeechFreeMinutes" as never, "60" as never, null, "test");
    expect(streamOf(await call("ask", {}, "f=name"))).toBeTruthy(); // the next call sees the new limit
  });
  it("the count: seconds of the caller's voice only (the quiet while the prompt played is cut); the 1st of the month, Eastern", async () => {
    const voice = Buffer.concat([Buffer.alloc(8000 * 5, 0xff), Buffer.alloc(8000 * 3, 0x10), Buffer.alloc(8000, 0xff)]);
    expect(se.audioSeconds(se.trimQuiet(voice))).toBe(4); // 3 seconds of voice plus a little either side
    expect(se.trimQuiet(Buffer.alloc(8000 * 4, 0xff)).length).toBe(0);
    expect((await se.monthStart(new Date("2026-12-04T03:00:00Z"))).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect((await se.monthStart(new Date("2026-12-01T04:30:00Z"))).toISOString()).toBe("2026-11-01T04:00:00.000Z"); // still Nov 30 in New York
    expect(se.engineFor("google_then_twilio", 3599, 60, true)).toBe("google");
    expect(se.engineFor("google_then_twilio", 3600, 60, true)).toBe("twilio");
  });
});

describe("safety", () => {
  it("not set up (no key or no relay address): every choice runs as Twilio", async () => {
    await mode("google");
    delete process.env.STT_STREAM_URL;
    expect(await call("ask", {}, "f=street")).not.toContain("<Stream");
    expect(se.engineFor("google", 0, 60, false)).toBe("twilio");
  });
  it("the relay's delivery needs the step's own signed token, once; the audio is never stored", async () => {
    const audio = Buffer.alloc(8000, 0x10);
    expect(await se.receiveStreamAudio({ callSid: SID, name: "gabc123", token: "wrong", hints: "", audio })).toEqual({ ok: false });
    const ok = await se.receiveStreamAudio({ callSid: SID, name: "gabc123", token: se.streamToken(SID, "gabc123"), hints: "", audio });
    expect(ok).toMatchObject({ ok: true, status: "done" });
    const again = await se.receiveStreamAudio({ callSid: SID, name: "gabc123", token: se.streamToken(SID, "gabc123"), hints: "", audio });
    expect(again).toEqual({ ok: true });
    const cols = Object.keys(schema.spokenAnswers);
    expect(cols).not.toContain("audio");
  });
  it("the relay keeps one step's audio in memory and sends it once when the stream stops", async () => {
    const { StepAudio } = await import("../cloudflare/stt-stream-worker.js");
    const s = new StepAudio();
    expect(s.onMessage(JSON.stringify({ event: "start", start: { callSid: SID, customParameters: { callSid: SID, name: "gx1", token: "t", hints: "Forest Road", back: "https://hupup.example/api/voice-stt-audio" } } }))).toBeNull();
    s.onMessage(JSON.stringify({ event: "media", media: { track: "inbound", payload: Buffer.alloc(160, 0x10).toString("base64") } }));
    const d = s.onMessage(JSON.stringify({ event: "stop" }))!;
    expect(d.url).toBe("https://hupup.example/api/voice-stt-audio");
    expect(d.body).toMatchObject({ callSid: SID, name: "gx1", token: "t", hints: "Forest Road" });
    expect(Buffer.from(d.body.audio, "base64").length).toBe(160);
    expect(s.delivery()).toBeNull(); // once
  });
});
