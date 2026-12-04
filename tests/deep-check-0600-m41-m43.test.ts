import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M41-M43 (Nov 27, 2026), on the setup of tests/staff-hold-music.test.ts.
   Hold music while staff are rung (Abraham, Nov 27, 2026, 1:20 AM; Owner switch): the caller waits in a private queue
   hearing the staff-wait songs; staff phones are called; press 1 joins them; nobody answers -> the line's voicemail. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  session: { callSid: "CAm42", fromNumber: "+18455550642", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAm42" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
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
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAm42") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550642" });

beforeAll(async () => {
  await saveSetting("staffWaitP29" as never, false as never); // the staff waits before P29 (Dec 3, 2026); P29 has its own test
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  // the caller's call row (deep check 06:00 M42/M43: the ring rounds and the press-1 claim are saved on it)
  await db.insert(schema.callSessions).values({ callSid: "CAm42", fromNumber: "+18455550642" });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode0" as never, "sequential" as never);
  await saveSetting("ringAttempts0" as never, "1" as never);
});

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";

const legsNow = async () => (await db.select({ d: schema.callSessions.data }).from(schema.callSessions).where(eq(schema.callSessions.callSid, "CAm42")))[0]?.d ?? {};

describe("deep check 06:00 M41-M43", () => {
  it("M43: two staff press 1 at the same moment: exactly one is joined, the other is hung up", async () => {
    await call("ring", {}, "k=0");
    const [a, b] = await Promise.all([call("staff-leg-accept", { Digits: "1" }, "c=CAm42&k=0", "CAstaff1"), call("staff-leg-accept", { Digits: "1" }, "c=CAm42&k=0", "CAstaff9")]);
    expect([a, b].filter((x) => String(x).includes("<Queue>staff-CAm42</Queue>"))).toHaveLength(1);
    expect([a, b].filter((x) => String(x).includes("<Hangup/>"))).toHaveLength(1);
  });
  it("M42: a leg that ended before its round was saved never stalls the rounds: the next round (here voicemail) starts", async () => {
    h.session.data = {};
    await db.update(schema.callSessions).set({ data: {} }).where(eq(schema.callSessions.callSid, "CAm42")); // a new call
    h.created.length = 0;
    h.updated.length = 0;
    // a status from a leg not (yet) in the list: remembered, and nothing moves on
    await call("staff-leg-status", { CallStatus: "failed" }, "c=CAm42&k=0&i=0", "CAstaff1");
    expect(h.updated).toHaveLength(0);
    expect((await legsNow()).endedLegs).toContain("CAstaff1");
    // the round places CAstaff1, which already ended: the round is saved without it and moves on by itself
    await call("ring", {}, "k=0");
    expect((await legsNow()).staffLegs).toEqual([]);
    expect(h.updated.some((u) => u.sid === "CAm42" && String(u.body.url).includes("/voicemail?x=0"))).toBe(true);
  });
  it("M41: the card-try wait on the Sola call is a staff leg, never saved as a hotline call", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toMatch(/STAFF_LEG_ACTIONS = new Set\(\[[^\]]*"pay-leg-wait"/);
  });
  it("M47: a staff phone calling in is not counted as a ring step: Office rang once, then voicemail (never Office again)", async () => {
    await saveSetting("staffHoldMusicOn", false);
    await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20\nMe | +18455550642 | 20" as never);
    h.session.data = {};
    const xml = String(await call("operator-done", { DialCallStatus: "no-answer" }, "k=0&i=0"));
    expect(xml).not.toContain("+18455550101");
    expect(xml).toContain("voicemail");
    await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
  });
});
