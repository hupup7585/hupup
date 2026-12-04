import { beforeAll, describe, expect, it, vi } from "vitest";

/* PH-25 (Dec 2, 2026): hold music while staff are rung. (a) plain ringing (today), (b) music and staff hear who is calling
   (draft words), (c) ringing first, then music (timer), (d) music only on the chosen lines. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  session: { callSid: "CAhold", fromNumber: "+18455550616", orderId: null as number | null, data: { callerName: "Cohen" } as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAhold" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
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
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAhold") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550616" });

beforeAll(async () => {
  await saveSetting("staffWaitP29" as never, false as never); // the staff waits before P29 (Dec 3, 2026); P29 has its own test
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  // the caller's call row (deep check 06:00 M42/M43: the ring rounds and the press-1 claim are saved on it)
  await db.insert(schema.callSessions).values({ callSid: "CAhold", fromNumber: "+18455550616" });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});

import { configDef, validateConfig } from "@/lib/config-registry";
import { getSettings } from "@/lib/settings";

const approve = () => ((globalThis as { __ov?: object }).__ov = { staff_whisper_caller: { text: "Caller {caller}.", approvedAt: new Date() } });
const draft = () => ((globalThis as { __ov?: object }).__ov = {});

describe("PH-25: hold music options", () => {
  it("(a) today: defaults are music off, all lines, staff hear only the extension", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.staffHoldMusicOn).toBe(true); // P29 (Abraham, Dec 3, 2026): on once its tests passed
    expect(d.staffHoldMusicLines).toBe("all");
    expect(d.staffWhisperCaller).toBe("off");
  });
  it("(a) music off: plain ringing, no queue", async () => {
    await saveSetting("staffHoldMusicOn", false);
    h.created.length = 0;
    const xml = await call("ring", {}, "k=0");
    expect(xml).not.toContain("<Enqueue");
    expect(xml).toContain("<Dial");
    await saveSetting("staffHoldMusicOn", true);
  });
  it("(d) only the chosen lines use the music; the others ring as usual", async () => {
    await saveSetting("staffHoldMusicLines" as never, "4" as never);
    const xml = await call("ring", {}, "k=0");
    expect(xml).not.toContain("<Enqueue");
    await saveSetting("staffHoldMusicLines" as never, "4, 0" as never);
    expect(await call("ring", {}, "k=0")).toMatch(/<Enqueue [^>]*>staff-CAhold<\/Enqueue>/);
    await saveSetting("staffHoldMusicLines" as never, "all" as never);
    expect(await call("ring", {}, "k=0")).toMatch(/<Enqueue [^>]*>staff-CAhold<\/Enqueue>/);
  });
  it("(d) the lines field takes all or ring line keys only", () => {
    const def = configDef("staffHoldMusicLines")!;
    expect(validateConfig(def, "all").ok).toBe(true);
    expect(validateConfig(def, "4, 0").ok).toBe(true);
    expect(validateConfig(def, "3").ok).toBe(false);
    expect(validateConfig(def, "").ok).toBe(false);
  });
  it("(c) ringing first for the set seconds, then the music", async () => {
    await saveSetting("timerStaffRingBeforeMusic" as never, 10 as never);
    const ring = await call("staff-hold", { QueueTime: "4" }, "k=0");
    expect(ring).toContain("ring-on-1s.wav");
    const music = await call("staff-hold", { QueueTime: "12" }, "k=0");
    expect(music).toMatch(/\/api\/music\/music\/\d+\/\d+\.wav/);
    await saveSetting("timerStaffRingBeforeMusic" as never, 0 as never);
  });
  it("(b) staff hear the caller's number before the extension, only once the words are approved", async () => {
    await saveSetting("staffWhisperCaller" as never, "number" as never);
    draft();
    let x = await call("staff-leg", {}, "c=CAhold&k=0", "CAstaffW");
    expect(x).not.toContain("Caller ");
    approve();
    x = await call("staff-leg", {}, "c=CAhold&k=0", "CAstaffW");
    expect(x).toContain("Caller 8 4 5, 5 5 5, 0 6 1 6. Call from Hup Up Attractions");
    expect(x).not.toContain("Cohen");
    await saveSetting("staffWhisperCaller" as never, "name_number" as never);
    x = await call("staff-leg", {}, "c=CAhold&k=0", "CAstaffW");
    expect(x).toContain("Caller Cohen, ");
    await saveSetting("staffWhisperCaller" as never, "off" as never);
    x = await call("staff-leg", {}, "c=CAhold&k=0", "CAstaffW");
    expect(x).not.toContain("Caller ");
    draft();
  });
  it("each new option saves and reads back", async () => {
    await saveSetting("staffWhisperCaller" as never, "name_number" as never);
    expect(((await getSettings()) as Record<string, unknown>).staffWhisperCaller).toBe("name_number");
    await saveSetting("staffWhisperCaller" as never, "off" as never);
  });
});
