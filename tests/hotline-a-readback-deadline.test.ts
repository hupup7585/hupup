import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 9: the Google voice read-back of a spoken answer had no time limit, and on a
   failure the caller was switched to keypad typing with no explanation. Now a 4-second limit; failed or slow = the
   approved "I heard: ..." line in the computer voice, with the same Confirm ending. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CArb", fromNumber: "+18455550193", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" },
  google: "fail" as "fail" | "slow",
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
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice, READBACK_DEADLINE_MS } from "@/lib/ivr/flow";

const call = (action: string, query = "") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CArb" }, callSid: "CArb", from: "+18455550193" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.GOOGLE_TTS_API_KEY = "tts-key";
  h.session.data = {};
  vi.stubGlobal("fetch", async (u: string) => {
    if (!String(u).startsWith("https://texttospeech.googleapis.com/")) throw new Error(`unexpected fetch ${u}`);
    if (h.google === "slow") return new Promise(() => undefined);
    return new Response("Google error", { status: 500 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function answer(text: string) {
  const [row] = await db.insert(schema.spokenAnswers).values({ callSid: "CArb", field: "name", recordingUrl: "https://api.twilio.com/x", status: "done", text }).returning();
  return row.id;
}

describe("Hotline A item 9: the spoken answer's read-back", () => {
  it("Google's voice fails: the computer voice says 'I heard: ...' with the Confirm ending (never a silent switch to typing)", async () => {
    h.google = "fail";
    const xml = await call("heard", `f=name&a=${await answer("yossi friedman")}`);
    expect(xml).not.toContain("/api/voice/type?");
    expect(said(xml)).toEqual(["I heard: Yossi Friedman.", "If that is correct, press 1. To try again, press 2."]);
    expect(xml).toContain('action="https://hupup.example/api/voice/confirm?f=name"');
  });
  it("Google's voice too slow: within the limit, the same computer-voice read-back", async () => {
    h.google = "slow";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = call("heard", `f=name&a=${await answer("sara klein")}`);
    await vi.advanceTimersByTimeAsync(READBACK_DEADLINE_MS + 50);
    const xml = await p;
    expect(READBACK_DEADLINE_MS).toBeLessThanOrEqual(5_000);
    expect(said(xml)[0]).toBe("I heard: Sara Klein.");
  });
});
