import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), item 7: a household name read from the directory is played as Google's voice
   (a signed link); the audio was made only when Twilio fetched the link, so a Google failure was silence where the
   name should be. Now the audio is made inside the step (short limit); Google failing or slow = the computer voice
   says the name. Simulated calls to the address lookup. */
const h = vi.hoisted(() => ({
  google: "ok" as "ok" | "fail" | "slow",
  made: 0,
  session: { callSid: "CAname", fromNumber: "+18455550401", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/prompt-recordings", async (orig) => ({
  ...(await orig<typeof import("@/lib/prompt-recordings")>()),
  synthesize: async () => {
    h.made++;
    if (h.google === "fail") throw new Error("Google down");
    if (h.google === "slow") return new Promise(() => undefined);
    return Buffer.from("mp3");
  },
  storeGoogleRecording: async () => null,
  recordingBytes: async () => null,
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { NAME_VOICE_DEADLINE_MS } from "@/lib/name-voice";

const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAname" }, callSid: "CAname", from: "+18455550401" });
const sayAll = (xml: string) => [...xml.matchAll(/<Say [^>]*>([\s\S]*?)<\/Say>/g)].map((m) => m[1].replace(/<[^>]+>/g, "")).join(" ");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.VERCEL_ENV = "preview";
  process.env.GOOGLE_TTS_API_KEY = "test-key";
  await db.insert(schema.directoryEntries).values({ lastName: "Schwartz", firstName: "Avram", house: "12", street: "FOREST RD", unit: null, town: "Monroe", zip: "10950", phone: "+18455550401" });
});
afterAll(() => {
  delete process.env.GOOGLE_TTS_API_KEY;
  vi.useRealTimers();
});
beforeEach(() => {
  h.session.data = { dirPhone: "+18455550401" };
  h.made = 0;
});

describe("Hotline A item 7: a name in Google's voice never goes silent", () => {
  it("Google works: the name plays as Google's voice (made once, in the step)", async () => {
    h.google = "ok";
    const xml = await call("addr-found");
    expect(xml).toContain("/api/voice-audio/name?");
    expect(sayAll(xml)).not.toContain("Schwartz");
    expect(h.made).toBe(1);
  });
  it("Google fails: the computer voice says the name (no link to a voice that is not there)", async () => {
    h.google = "fail";
    const xml = await call("addr-found");
    expect(xml).not.toContain("/api/voice-audio/name?");
    expect(sayAll(xml)).toContain("Schwartz, Avram");
  });
  it("Google slow: within the limit, the computer voice says the name", async () => {
    h.google = "slow";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = call("addr-found");
    await vi.advanceTimersByTimeAsync(NAME_VOICE_DEADLINE_MS + 50);
    const xml = await p;
    vi.useRealTimers();
    expect(xml).not.toContain("/api/voice-audio/name?");
    expect(sayAll(xml)).toContain("Schwartz, Avram");
  });
});
