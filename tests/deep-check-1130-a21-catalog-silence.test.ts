import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00, A21: the catalog-by-email step (key 8, email) asked again without end when the caller said
 * nothing: nothing heard went straight back to the same question, so a silent caller (or a phone left off the hook) kept
 * the call up for ever. Now nothing heard takes the usual no-key path ("We did not get your choice" and the same
 * question), and after the Admin no-key time (60 seconds to start) the call ends like every other screen. No new words. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAa21", fromNumber: "+18455552121", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAa21", ...body }, callSid: "CAa21", from: "+18455552121" });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const redirect = (xml: string) => plain(xml).match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "");
const said = (xml: string) => [...plain(xml).matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]);

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  delete process.env.GOOGLE_STT_API_KEY;
  delete process.env.GOOGLE_TTS_API_KEY; // Twilio's own speech on this step
  vi.useFakeTimers({ toFake: ["Date"] });
});

/** Follow the call's redirects (no key, nothing said) until it hangs up or a step repeats too often. */
async function silentCaller(start: string, secondsPerStep: number, maxSteps = 60) {
  let [action, q] = start.split("?");
  const steps: string[] = [];
  for (let i = 0; i < maxSteps; i++) {
    vi.setSystemTime(new Date(Date.now() + secondsPerStep * 1000));
    const xml = await call(action, {}, q ?? "");
    steps.push(action);
    if (xml.includes("<Hangup/>")) return { ended: true, steps, last: xml };
    // the question's speech listener: nothing said goes to its action with no SpeechResult
    const listen = plain(xml).match(/<Gather[^>]*input="speech dtmf"[^>]*action="([^"]+)"/)?.[1];
    const next = listen ? listen.replace("https://hupup.example/api/voice/", "") : redirect(xml);
    if (!next) return { ended: false, steps, last: xml };
    [action, q] = next.split("?");
  }
  return { ended: false, steps, last: "" };
}

describe("A21: silence on the catalog email step", () => {
  it("nothing said: the no-key line and the same question, then the call ends after the no-key time (never asks for ever)", async () => {
    vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
    const r = await silentCaller("catalog-part?part=local", 15);
    expect(r.ended, r.steps.join(" > ")).toBe(true);
    expect(r.steps).toContain("idle");
    expect(said(r.last).join(" "), JSON.stringify(said(r.last))).toContain(PROMPTS.no_input_final.text);
    expect(r.steps.filter((s) => s === "catalog-part").length).toBeLessThan(10);
  });

  it("something said still goes on to the read-back, no no-key line", async () => {
    vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
    const xml = await call("catalog-said", { SpeechResult: "y o s s i" }, "part=local");
    expect(redirect(xml)).toBe("catalog-got?part=local");
    expect(said(xml)).not.toContain(PROMPTS.no_choice.text);
  });
});
