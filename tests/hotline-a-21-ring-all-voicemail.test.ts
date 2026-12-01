import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 21: "ring all" (several phones at once) without hold music. In one Dial the first phone to
   answer stops every other phone, so a staff phone's own voicemail picking up ended the ring for everyone. Each phone is
   now called on its own (the staff-call path, as with hold music), and the caller hears the usual ringing meanwhile:
   one phone's voicemail answering (and never pressing 1) leaves the other phones ringing. Simulated call. */
const h = vi.hoisted(() => ({
  created: [] as { to: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({
  ...(await orig<typeof import("@/lib/jewish-calendar")>()),
  isShabbosOrYomTov: () => false,
  erevCandleLighting: () => null,
  bookingLock: () => ({ locked: false, opensAt: null }),
}));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign((sid: string) => ({ update: async (body: Record<string, unknown>) => (h.updated.push({ sid, body }), {}) }), {
      create: async (p: { to: string }) => (h.created.push(p), { sid: `CAra${h.created.length}` }),
    }),
  }),
}));

import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const SID = "CAq21";
const call = (action: string, body: Record<string, string> = {}, q = "", sid = SID) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550621" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await saveSetting("staffHoldMusicOn", false);
  await saveSetting("ringTargets5" as never, "Office | +18455550101 | 20\nSara | +18455550102 | 20" as never);
  await saveSetting("ringMode5" as never, "simultaneous" as never);
  await saveSetting("ringAttempts5" as never, "1" as never);
});

describe("Hotline A item 21: ring all without hold music", () => {
  it("each phone is its own call; the caller waits with the usual ringing; one phone's voicemail answering leaves the other ringing", async () => {
    await call("incoming");
    const xml = await call("ring", {}, "k=5");
    expect(xml).not.toContain("<Dial");
    expect(xml).toMatch(/<Enqueue [^>]*waitUrl="[^"]*staff-hold\?k=5&amp;rb=1"/);
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102"]);
    // the waiting caller hears ringing (no music chosen)
    const wait = await call("staff-hold", { QueueTime: "5" }, "k=5&rb=1");
    expect(wait).toContain("ring-on-1s.wav");
    // Office's own voicemail picks up: it hears the announcement, never presses 1, and that call ends
    const leg = await call("staff-leg", {}, `c=${SID}&k=5`, "CAra1");
    expect(leg).toContain("<Hangup/>");
    await call("staff-leg-status", { CallStatus: "completed" }, `c=${SID}&k=5&i=0`, "CAra1");
    // Sara's phone is still ringing: never stopped, and the caller is not sent to voicemail
    expect(h.updated.filter((u) => u.sid === "CAra2")).toEqual([]);
    expect(h.updated.filter((u) => u.sid === SID)).toEqual([]);
    // Sara presses 1: joined to the caller
    const take = await call("staff-leg-accept", { Digits: "1" }, `c=${SID}&k=5`, "CAra2");
    expect(take).toContain("<Queue>");
  });
});
