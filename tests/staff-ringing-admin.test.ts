import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 9 (Abraham, Dec 2, 2026): staff ringing timing in Admin. The announcement's plays (2 today), how long
 * a staff "2" (pass) counts (10 minutes today), and which lines wait out a call ended early with ringing (customer
 * service, ring key 4, today).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, erevCandleLighting: () => null, bookingLock: () => ({ locked: false, opensAt: null }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { ensureSession, updateSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";

const SID = "CAstaff9";
const call = (action: string, body: Record<string, string> = {}, q = "", sid = SID) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550909" });
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");
const gathers = (xml: string) => (xml.match(/<Gather /g) ?? []).length;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await saveSetting("staffHoldMusicOn", false);
  for (const k of ["5", "4"]) {
    await set(`ringTargets${k}`, "Office | +18455550101 | 20\nSara | +18455550102 | 20");
    await set(`ringMode${k}`, "sequential");
    await set(`ringAttempts${k}`, "1");
    await set(`ringAccept${k}`, "true");
  }
  await ensureSession(SID, "+18455550909");
});

describe("9A item 9: staff ringing", () => {
  it("the announcement plays twice today (8 then 6 seconds); 3 from Admin", async () => {
    const two = await call("staff-leg", {}, `c=${SID}&k=5`, "CAleg1");
    expect(gathers(two)).toBe(2);
    expect(two).toMatch(/timeout="8"[^]*timeout="6"/);
    await set("timerStaffAcceptPlays", "3");
    const three = await call("staff-leg", {}, `c=${SID}&k=5`, "CAleg2");
    expect(gathers(three)).toBe(3);
    await set("timerStaffAcceptPlays", "2");
  });
  it("wait-out ringing: only customer service (4) today; line 5 too once listed in Admin", async () => {
    await updateSession(SID, { data: { ringStart: Date.now() } });
    expect(await call("operator-done", { DialCallStatus: "busy" }, "k=5&i=0")).not.toContain("ring-on-1s.wav");
    await updateSession(SID, { data: { ringStart: Date.now() } });
    expect(await call("operator-done", { DialCallStatus: "busy" }, "k=4&i=0")).toContain("ring-on-1s.wav");
    await set("phoneWaitOutLines", "4, 5");
    await updateSession(SID, { data: { ringStart: Date.now() } });
    expect(await call("operator-done", { DialCallStatus: "busy" }, "k=5&i=0")).toContain("ring-on-1s.wav");
    await set("phoneWaitOutLines", "");
    await updateSession(SID, { data: { ringStart: Date.now() } });
    expect(await call("operator-done", { DialCallStatus: "busy" }, "k=4&i=0")).not.toContain("ring-on-1s.wav");
    await set("phoneWaitOutLines", "4");
  });
  it("a staff 2 counts for 10 minutes today: 11 minutes later it no longer counts as a pass", async () => {
    await set("ringAccept5", "false"); // without the announcement a completed call is a conversation, unless it was a pass
    await updateSession(SID, { data: { rejectedAt: Date.now() - 11 * 60_000 } });
    expect(await call("operator-done", { DialCallStatus: "completed" }, "k=5&i=1&w=1")).toContain("<Hangup/>");
    await updateSession(SID, { data: { rejectedAt: Date.now() - 11 * 60_000 } });
    await set("timerStaffPassMinutes", "15");
    const passed = await call("operator-done", { DialCallStatus: "completed" }, "k=5&i=1&w=1");
    expect(passed).not.toContain("<Hangup/>"); // still a pass: on to voicemail, not "the conversation ended"
    await set("timerStaffPassMinutes", "10");
    await set("ringAccept5", "true");
  });
  it("Admin: the three are editable and checked", () => {
    for (const k of ["timerStaffAcceptPlays", "timerStaffPassMinutes", "phoneWaitOutLines"]) expect(configDef(k)!.mode).toBe("edit");
    expect(configDef("phoneWaitOutLines")!.rule!("4, 9")).toMatch(/ring keys/);
  });
});
