import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 2:58 PM, V6 (line 8 included): the missed-call alert named only the last main-menu key, so a
   school's call (main menu 1, bookings 9, line 8 rings, the caller hangs up) said "Key 1". It now names the line rung:
   "Key 1, Schools and Corporate Orders". A later main-menu key clears it. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  alerts: [] as { how: string; data: Record<string, unknown> | null }[],
  session: { callSid: "CAv6", fromNumber: "+18455550706", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAv6" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async (x: { how: string; data: Record<string, unknown> | null }) => void h.alerts.push({ how: x.how, data: x.data ? { ...x.data } : null }) }));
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { missedKey } from "@/lib/owner-alerts";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAv6") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550706" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await saveSetting("ringTargets8" as never, "Schools | +18455550108 | 20" as never);
  await saveSetting("ringAttempts8" as never, "1" as never);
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

describe("V6 missed-call alert names the line rung", () => {
  it("main menu 1, bookings 9 (schools, line 8), hang up while ringing: 'Key 1, Schools and Corporate Orders'", async () => {
    await fresh();
    await call("menu-choice", { Digits: "1" });
    const b = await call("book-choice", { Digits: "9" });
    expect(b).toContain("ring?k=8");
    await call("ring", {}, "k=8");
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts.map((a) => a.how)).toEqual(["hung_up_ringing"]);
    expect(missedKey(h.alerts[0].data as never, await getSettings())).toBe("Key 1, Schools and Corporate Orders");
  });
  it("a later main-menu key clears the line; without settings the old words stay", async () => {
    expect(missedKey({ menuKeys: ["1"], ringLine: "8", missed: "no_answer" }, await getSettings())).toBe("Key 1, Schools and Corporate Orders (no one answered)");
    expect(missedKey({ menuKeys: ["0"], missed: "no_answer" })).toBe("Key 0 (no one answered)");
    await fresh();
    h.session.data = { menuKeys: ["1"], ringLine: "8" };
    await call("menu-choice", { Digits: "7" });
    expect(h.session.data.ringLine).toBeUndefined();
  });
});

describe("V7 (NOT FIXED T18): bookings key 0 after hours, then star", () => {
  it("star back to the bookings menu, main menu 7, hang up: no 'reached voicemail' alert, not a voicemail call", async () => {
    await fresh();
    await call("cs-closed");
    expect(h.session.outcome).toBe("voicemail");
    await call("cs-closed-key", { Digits: "*" });
    expect(h.session.outcome).toBe("browsing");
    await call("menu-choice", { Digits: "7" });
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts.map((a) => a.how)).not.toContain("voicemail_no_message");
    expect(h.session.outcome).not.toBe("voicemail");
  });
});

describe("V22 talked with staff, then Twilio's end-of-call notice before the Dial step", () => {
  it("staff pressed 1 and talked; the call ends before operator-done is logged: no missed-call alert", async () => {
    await fresh();
    await call("ring", {}, "k=8");
    await call("whisper-accept", { Digits: "1", ParentCallSid: "CAv6" }, "", "CAstaffleg");
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts).toEqual([]);
  });
  it("still a missed call when nobody pressed 1", async () => {
    await fresh();
    await call("ring", {}, "k=8");
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts.map((a) => a.how)).toEqual(["hung_up_ringing"]);
  });
});

describe("Decision 13 (Abraham, Nov 30, 2026, 10:44 PM ET): a recorded delivery note counts as a message (V23 undone)", () => {
  it("directions recorded (Box 34), then a line rings and the caller hangs up: no missed-call alert", async () => {
    await fresh();
    const { deliveryInstructionsBox } = await import("@/lib/voicemail");
    const box = await deliveryInstructionsBox();
    await db.insert(schema.voicemails).values({ boxId: box.id, callSid: "CAv6", fromNumber: "+18455550706", recordingSid: "REdir", recordingUrl: "https://api.twilio.com/x/REdir", durationSec: 9, state: "submitted", transcriptionStatus: "off" });
    await call("ring", {}, "k=8");
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts.map((a) => a.how)).toEqual([]);
  });
  it("without a delivery note the same call still sends the missed-call alert", async () => {
    await fresh();
    await db.delete(schema.voicemails).where(eq(schema.voicemails.callSid, "CAv6"));
    await call("ring", {}, "k=8");
    await handleCallStatus("CAv6", "completed");
    expect(h.alerts.map((a) => a.how)).toEqual(["hung_up_ringing"]);
  });
});
