import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 28, 2026, with hold music while staff are rung (Owner switch):
   S9  a caller who hangs up while waiting gets the Owner's missed-call alert ("hung up while ringing"), as without music;
       a caller who talked to staff does not.
   S10 the staff calls ended after that hang-up never start another ring round. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  alerts: [] as string[],
  session: { callSid: "CAs9", fromNumber: "+18455550617", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAs9" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async (x: { how: string }) => void h.alerts.push(x.how) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign((sid: string) => ({ update: async (body: Record<string, unknown>) => (h.updated.push({ sid, body }), {}) }), {
      create: async (p: { to: string; url: string; statusCallback: string }) => (h.created.push(p), { sid: `CAstaff${h.created.length}` }),
    }),
  }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAs9") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550617" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20\nSara | +18455550102 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});
const fresh = async () => {
  await db.delete(schema.callEvents);
  h.session.data = {};
  h.session.status = "in_progress";
  h.session.outcome = "browsing";
  h.alerts.length = 0;
  h.created.length = 0;
  h.updated.length = 0;
};

describe("deep check Nov 28 S9 + S10: caller hangs up while waiting with hold music", () => {
  it("hang-up in the queue: no second ring round, and the missed-call alert", async () => {
    await fresh();
    await call("ring", {}, "k=0");
    expect(h.created).toHaveLength(1); // the first number of the list
    await call("staff-hold", { QueueTime: "5" }, "k=0");
    await call("staff-queue-exit", { QueueResult: "hangup" }, "k=0");
    // the staff call that the queue exit ended reports back: the second number must not be rung for a caller who left
    await call("staff-leg-status", { CallStatus: "completed" }, "c=CAs9&k=0&i=0", "CAstaff1");
    expect(h.created).toHaveLength(1);
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual(["hung_up_ringing"]);
  });
  it("hang-up between two music pieces (no queue exit yet): the missed-call alert", async () => {
    await fresh();
    await call("ring", {}, "k=0");
    await call("staff-hold", { QueueTime: "5" }, "k=0");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual(["hung_up_ringing"]);
  });
  it("the caller talked to staff (bridged): no missed-call alert", async () => {
    await fresh();
    await call("ring", {}, "k=0");
    await call("staff-hold", { QueueTime: "5" }, "k=0");
    await call("staff-queue-exit", { QueueResult: "bridged" }, "k=0");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual([]);
  });
  it("without hold music, a hang-up while ringing still sends the alert (unchanged)", async () => {
    await fresh();
    await saveSetting("staffHoldMusicOn", false);
    await call("ring", {}, "k=0");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual(["hung_up_ringing"]);
    await saveSetting("staffHoldMusicOn", true);
  });
  it("deep check Nov 29 T5: without hold music, a hang-up while the next round rings (logged as the next step) still sends the alert", async () => {
    await fresh();
    await saveSetting("staffHoldMusicOn", false);
    await saveSetting("ringAttempts0" as never, "2" as never);
    await call("ring", {}, "k=0");
    const next = await call("operator-done", { DialCallStatus: "no-answer" }, "k=0&i=0");
    expect(next).toContain("<Dial"); // the next round rings
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual(["hung_up_ringing"]);
    await saveSetting("ringAttempts0" as never, "1" as never);
    await saveSetting("staffHoldMusicOn", true);
  });
  it("deep check Nov 29 T5: without hold music, a call staff answered and talked on: no missed-call alert", async () => {
    await fresh();
    await saveSetting("staffHoldMusicOn", false);
    await call("ring", {}, "k=0");
    await call("whisper-accept", { Digits: "1", ParentCallSid: "CAs9" }, "", "CAstaff1"); // pressed 1 (deep check D2)
    await call("operator-done", { DialCallStatus: "completed" }, "k=0&i=0");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual([]);
    await saveSetting("staffHoldMusicOn", true);
  });
  it("deep check Nov 29 T18: bookings key 0 after hours, then key 1 and keep booking, then hang up: no 'reached voicemail' alert", async () => {
    await fresh();
    await call("cs-closed");
    expect(h.session.outcome).toBe("voicemail");
    await call("cs-closed-key", { Digits: "1" });
    expect(h.session.outcome).toBe("browsing");
    await call("cats");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual([]);
  });
  it("deep check Nov 29 T19: key 9 with its own box switched off (Main takes the message): hang up with no message, never a missed-call alert", async () => {
    await fresh();
    const { boxForKey } = await import("@/lib/voicemail");
    const { eq } = await import("drizzle-orm");
    const b9 = await boxForKey("9");
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, b9.id));
    await call("voicemail", {}, "x=9");
    await handleCallStatus("CAs9", "completed");
    expect(h.alerts).toEqual([]);
    await db.update(schema.voicemailBoxes).set({ enabled: true }).where(eq(schema.voicemailBoxes.id, b9.id));
  });
});
