import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00, Z27: a caller who hangs up while leaving a message. Twilio's "call ended" can arrive before
 * the recording's own callback, so no message is saved yet and the Owner got "hung up without a message" AND then the
 * voicemail alert. Now Twilio is asked (free) whether the message step recorded on this call; if so, only the voicemail
 * alert. Hanging up at the tone with nothing recorded still gives the missed-call alert. Simulated calls. */
const h = vi.hoisted(() => ({ alerts: [] as { callSid: string; how: string }[], recordings: {} as Record<string, { source: string; duration: string }[]> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async (a: { callSid: string; how: string }) => void h.alerts.push(a) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ recordings: { list: async (q: { callSid: string }) => h.recordings[q.callSid] ?? [] } }),
}));

import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455552701" });

async function toTheTone(sid: string) {
  await call(sid, "incoming");
  await call(sid, "ring", {}, { k: "8" });
  await call(sid, "voicemail", {}, { x: "8" });
  await call(sid, "vm-greeting-key", { Digits: "" }, { x: "8", g: "vm_after_hours" });
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("ringTargets8", "Rivky | +18455550188 | 20");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T02:00:00Z")); // Tue Dec 1, 9:00 PM ET
});

describe("Z27: hung up while recording a message", () => {
  it("the call ends before the recording's callback: no missed-call alert (the voicemail alert follows)", async () => {
    const sid = "CAz27a";
    await toTheTone(sid);
    h.recordings[sid] = [{ source: "RecordVerb", duration: "-1" }]; // Twilio: the message step is still saving it
    await handleCallStatus(sid, "completed"); // arrives first
    expect(h.alerts.filter((a) => a.callSid === sid)).toEqual([]);
  });
  it("hung up at the tone with nothing recorded: the missed-call alert, as before", async () => {
    const sid = "CAz27b";
    await toTheTone(sid);
    h.recordings[sid] = [];
    await handleCallStatus(sid, "completed");
    expect(h.alerts.filter((a) => a.callSid === sid).map((a) => a.how)).toEqual(["voicemail_no_message"]);
  });
  it("only the whole-call recording (call recording on), no message: the missed-call alert", async () => {
    const sid = "CAz27c";
    await toTheTone(sid);
    h.recordings[sid] = [{ source: "StartCallRecordingAPI", duration: "95" }];
    await handleCallStatus(sid, "completed");
    expect(h.alerts.filter((a) => a.callSid === sid).map((a) => a.how)).toEqual(["voicemail_no_message"]);
  });
});
