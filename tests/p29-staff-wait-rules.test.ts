import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Hold music while staff are rung (Abraham, Nov 27, 2026, 1:20 AM; Owner switch): the caller waits in a private queue
   hearing the staff-wait songs; staff phones are called; press 1 joins them; nobody answers -> the line's voicemail. */
const h = vi.hoisted(() => ({
  created: [] as { to: string; url: string; statusCallback: string }[],
  updated: [] as { sid: string; body: Record<string, unknown> }[],
  fail: [] as string[], // numbers whose call cannot be placed (a bad number)
  onCreate: null as null | (() => Promise<void>),
  session: { callSid: "CAp29", fromNumber: "+18455550616", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async (sid: string) => (sid === "CAp29" ? h.session : null),
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign((sid: string) => ({ update: async (body: Record<string, unknown>) => (h.updated.push({ sid, body }), {}) }), {
      create: async (p: { to: string; url: string; statusCallback: string; from?: string; timeout?: number }) => {
        if (h.fail.includes(p.to)) throw new Error("invalid number");
        h.created.push(p);
        if (h.onCreate) await h.onCreate();
        return { sid: `CAstaff${h.created.length}` };
      },
    }),
  }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { handleVoice, P29_CLOCK } from "@/lib/ivr/flow";
import { PHONE_TIMERS } from "@/lib/ivr/timers";

/*
 * P29 (Abraham through Hark, Dec 3, 2026, 11:37 PM ET, with the 20-second correction): the staff wait rules. A fake
 * clock: each wait the system makes is recorded and the test moves time forward by exactly that much.
 */
const call = (action: string, body: Record<string, string> = {}, q = "", sid = "CAp29") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550616" });
let now = 1_800_000_000_000;
const waits: number[] = [];
const pending: (() => void)[] = [];
const settle = async () => { for (let n = 0; n < 30; n++) await new Promise((r) => setImmediate(r)); };
/** let the system's waits run, moving the clock by each wait */
const runWaits = async () => { while (pending.length) { pending.shift()!(); await settle(); } };
const voicemail = () => h.updated.some((u) => u.sid === "CAp29" && String(u.body.url).includes("/voicemail?x=0"));

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  vi.spyOn(Date, "now").mockImplementation(() => now);
  P29_CLOCK.sleep = (ms: number) => new Promise<void>((r) => { waits.push(ms); pending.push(() => { now += ms; r(); }); });
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await db.insert(schema.callSessions).values({ callSid: "CAp29", fromNumber: "+18455550616" });
  await saveSetting("operatorTargets" as never, "Ann | +18455550101 | 30\nBen | +18455550102 | 30\nCal | +18455550103 | 30" as never);
  await saveSetting("operatorMode" as never, "simultaneous" as never); // even "ring all" is one at a time under P29
  await saveSetting("ringAttempts0" as never, "2" as never);
});
beforeEach(async () => {
  h.created.length = 0; h.updated.length = 0; waits.length = 0; pending.length = 0; h.fail.length = 0; h.onCreate = null;
  h.session.data = {};
  await db.update(schema.callSessions).set({ data: {}, status: "in_progress" }).where(eq(schema.callSessions.callSid, "CAp29"));
});
const legEnds = async (n: number, status = "no-answer") => { await call("staff-leg-status", { CallStatus: status }, `c=CAp29&k=0&i=${n}`, `CAstaff${n + 1}`); await settle(); };

describe("P29: the staff wait rules", () => {
  it("on by default (hold music and the rules), 20 and 10 seconds in Admin", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).staffHoldMusicOn).toBe(true);
    expect((SETTING_DEFAULTS as Record<string, unknown>).staffWaitP29).toBe(true);
    expect(PHONE_TIMERS.find((t) => t.key === "timerStaffP29Ring")?.default).toBe(20);
    expect(PHONE_TIMERS.find((t) => t.key === "timerStaffP29Gap")?.default).toBe(10);
  });

  it("music from second 0: no ringing sound at any point, even with the old ring-first timer set", async () => {
    await saveSetting("timerStaffRingBeforeMusic" as never, "30" as never);
    const xml = await call("ring", {}, "k=0");
    expect(xml).toMatch(/<Enqueue [^>]*waitUrl="[^"]*staff-hold\?k=0"/);
    for (const qt of ["0", "5", "25"]) {
      const m = await call("staff-hold", { QueueTime: qt }, "k=0");
      expect(m).toMatch(/\/api\/music\/music\/\d+\/\d+\.wav/);
      expect(m).not.toContain("ring-on-1s");
    }
    await saveSetting("timerStaffRingBeforeMusic" as never, "0" as never);
  });

  it("one phone at a time in the staff order, 20 seconds each; the hotline number shows", async () => {
    await call("ring", {}, "k=0");
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101"]);
    expect((h.created[0] as unknown as { timeout: number }).timeout).toBe(20);
    expect((h.created[0] as unknown as { from: string }).from).toBe("+18454157585");
  });

  it("a reject keeps the full 20 seconds, then the 10-second gap, then the next phone", async () => {
    await call("ring", {}, "k=0");
    now += 3000; // Ann rejects after 3 seconds
    await legEnds(0, "busy");
    expect(h.created).toHaveLength(1); // nothing new yet
    expect(waits).toEqual([27_000]); // 17 seconds left of her 20, then the 10-second gap
    await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102"]);
  });

  it("no answer for 20 seconds: the 10-second gap, then the next phone; never voicemail in between", async () => {
    await call("ring", {}, "k=0");
    now += 20_000;
    await legEnds(0);
    expect(waits).toEqual([10_000]);
    expect(voicemail()).toBe(false);
    await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102"]);
  });

  it("voicemail right after the last phone's full 20 seconds (no gap after the last); each phone tried once", async () => {
    await call("ring", {}, "k=0");
    for (const n of [0, 1]) { now += 20_000; await legEnds(n); await runWaits(); }
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102", "+18455550103"]);
    now += 2000; // Cal rejects after 2 seconds
    await legEnds(2, "busy");
    expect(voicemail()).toBe(false);
    expect(waits.at(-1)).toBe(18_000);
    await runWaits();
    expect(voicemail()).toBe(true);
    expect(h.created).toHaveLength(3);
  });

  it("an answer at any point bridges the caller; nothing more rings and no voicemail", async () => {
    await call("ring", {}, "k=0");
    now += 20_000; await legEnds(0); await runWaits(); // Ben's phone now rings
    const take = await call("staff-leg-accept", { Digits: "1" }, "c=CAp29&k=0", "CAstaff2");
    expect(take).toContain("<Queue>staff-CAp29</Queue>");
    h.session.data = { ...h.session.data, staffBridged: "CAstaff2" };
    await db.update(schema.callSessions).set({ data: { ...(h.session.data as object), staffBridged: "CAstaff2" } }).where(eq(schema.callSessions.callSid, "CAp29"));
    now += 300_000; await legEnds(1, "completed"); await runWaits();
    expect(h.created).toHaveLength(2);
    expect(voicemail()).toBe(false);
  });

  it("switch off: the waits before P29 (ring-first timer works again)", async () => {
    await saveSetting("staffWaitP29" as never, false as never);
    await saveSetting("timerStaffRingBeforeMusic" as never, "30" as never);
    expect(await call("staff-hold", { QueueTime: "5" }, "k=0")).toContain("ring-on-1s");
    await saveSetting("timerStaffRingBeforeMusic" as never, "0" as never);
    await saveSetting("staffWaitP29" as never, true as never);
  });
  // Phone audit (Dec 4, 2026)
  it("a phone that cannot be rung is skipped: the next phone rings, not voicemail", async () => {
    h.fail.push("+18455550102"); // Ben's number fails
    await call("ring", {}, "k=0");
    now += 20_000; await legEnds(0); await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550103"]);
    expect(voicemail()).toBe(false);
  });

  it("the first phone cannot be rung: the music still starts and the second phone rings", async () => {
    h.fail.push("+18455550101");
    const xml = await call("ring", {}, "k=0");
    expect(xml).toMatch(/<Enqueue [^>]*waitUrl="[^"]*staff-hold\?k=0"/);
    expect(h.created.map((c) => c.to)).toEqual(["+18455550102"]);
  });

  it("a staff phone that answered past its 20 seconds still leaves the 10-second gap", async () => {
    await call("ring", {}, "k=0");
    now += 40_000; // answered at 15 s, the announcement ran on; the leg ends at 40 s
    await legEnds(0, "completed");
    expect(waits).toEqual([10_000]);
  });

  it("the caller hangs up while the next phone is being called: that phone is stopped at once", async () => {
    await call("ring", {}, "k=0");
    h.onCreate = async () => { await db.update(schema.callSessions).set({ data: { ...(h.session.data as object), callerLeftQueue: true } }).where(eq(schema.callSessions.callSid, "CAp29")); };
    now += 20_000; await legEnds(0); await runWaits();
    expect(h.created).toHaveLength(2);
    expect(h.updated).toContainEqual({ sid: "CAstaff2", body: { status: "completed" } });
    expect(voicemail()).toBe(false);
  });

  it("a line without hold music keeps its ringing: all phones at once in ring all, never one at a time", async () => {
    await saveSetting("staffHoldMusicLines" as never, "4" as never);
    const xml = await call("ring", {}, "k=0");
    expect(xml).toMatch(/staff-hold\?k=0&amp;rb=1/);
    expect(h.created).toHaveLength(3);
    await saveSetting("staffHoldMusicLines" as never, "all" as never);
  });

  it("the timer was lost after the last phone: the hold music's backup sends voicemail 5 seconds after its 20", async () => {
    await call("ring", {}, "k=0");
    for (const n of [0, 1]) { now += 20_000; await legEnds(n); await runWaits(); }
    now += 2000; await legEnds(2, "busy");
    pending.length = 0; // the wait was cut off (the function stopped)
    h.session.data = { ...h.session.data, staffLegs: [] }; // as the database has it (the test session copy is not reread)
    now += 18_000; // Cal's 20 seconds are over
    await call("staff-hold", { QueueTime: "90" }, "k=0");
    expect(voicemail()).toBe(false);
    now += 6000; // 26 seconds after Cal's phone started
    await call("staff-hold", { QueueTime: "96" }, "k=0");
    expect(voicemail()).toBe(true);
  });

  it("a phone taken off the list during the call is skipped; the others keep their turn (never twice, never skipped)", async () => {
    await call("ring", {}, "k=0");
    await saveSetting("operatorTargets" as never, "Ann | +18455550101 | 30\nCal | +18455550103 | 30" as never); // Ben goes on Do Not Disturb
    now += 20_000; await legEnds(0); await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550103"]);
    now += 20_000; await call("staff-leg-status", { CallStatus: "no-answer" }, "c=CAp29&k=0&i=2", "CAstaff2"); await settle(); await runWaits(); // Cal keeps his own turn (third)
    expect(h.created).toHaveLength(2); // Cal was the last: voicemail, Ann is never rung again
    expect(voicemail()).toBe(true);
    await saveSetting("operatorTargets" as never, "Ann | +18455550101 | 30\nBen | +18455550102 | 30\nCal | +18455550103 | 30" as never);
  });

  it("a second line rung later in the same call starts fresh (an earlier line's finished turns never block it)", async () => {
    h.session.data = { p29Done: [0, 1, 2], p29Phones: ["+18455550109"], p29Mode: true, p29I: 2, p29At: 1 };
    await db.update(schema.callSessions).set({ data: h.session.data }).where(eq(schema.callSessions.callSid, "CAp29"));
    await call("ring", {}, "k=0");
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101"]);
    now += 20_000; await legEnds(0); await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102"]);
  });

  it("turning the switch off mid-call does not change a call already waiting", async () => {
    await call("ring", {}, "k=0");
    await saveSetting("staffWaitP29" as never, false as never);
    now += 20_000; await legEnds(0);
    expect(waits).toEqual([10_000]);
    await runWaits();
    expect(h.created.map((c) => c.to)).toEqual(["+18455550101", "+18455550102"]);
    await saveSetting("staffWaitP29" as never, true as never);
  });
});
