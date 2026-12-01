import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 19: with hold music while staff are rung, the queue's time limit sends the caller to
   voicemail and ends the staff calls. Those staff calls ending used to start the next ring round: staff phones rang
   again and the caller was pulled out of the voicemail (their message cut off). Now the queue is done for every result
   except a connected call. Simulated call with real call sessions. */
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
      create: async (p: { to: string }) => (h.created.push(p), { sid: `CAleg${h.created.length}` }),
    }),
  }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const SID = "CAq19";
const call = (action: string, body: Record<string, string> = {}, q = "", sid = SID) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550619" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20\nSara | +18455550102 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "2" as never);
});

describe("Hotline A item 19: the queue time limit never rings staff again", () => {
  it("time limit: the caller goes to voicemail; the staff call it ends starts no new round and never redirects the caller", async () => {
    await call("incoming");
    await call("ring", {}, "k=0");
    expect(h.created).toHaveLength(1); // round 1: the first number
    const leave = await call("staff-hold", { QueueTime: "99999" }, "k=0");
    expect(leave).toContain("<Leave/>");
    const exit = await call("staff-queue-exit", { QueueResult: "leave" }, "k=0");
    expect(exit).toMatch(/voicemail\?x=0/);
    // the staff call the exit ended reports back
    await call("staff-leg-status", { CallStatus: "completed" }, `c=${SID}&k=0&i=0`, "CAleg1");
    expect(h.created).toHaveLength(1); // no second round
    expect(h.updated.filter((u) => u.sid === SID)).toEqual([]); // the caller is never pulled out of the voicemail
  });
});
