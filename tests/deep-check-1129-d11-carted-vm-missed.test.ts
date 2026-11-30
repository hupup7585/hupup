import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 (D-phone-3, temporary): the missed-call alert ("reached voicemail and hung up without leaving a
   message") depends on the call's outcome being "voicemail" or the very last step being "voicemail". A caller with
   items in the cart keeps outcome "carted" in the voicemail step (flow.ts voicemail handler), and once the greeting has
   played the last step is vm-greeting-key / vm-recorded, so a caller with a cart who presses bookings key 9 (schools,
   line 8) or key 0, gets no answer, hears the greeting and hangs up at the tone gets NO alert; the same call without a
   cart does. */
const h = vi.hoisted(() => ({ alerts: [] as { callSid: string; how: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async (a: { callSid: string; how: string }) => void h.alerts.push(a) }));

import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { updateSession } from "@/lib/ivr/session";
import { saveSetting } from "@/lib/settings";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550633" });

async function schoolsNoAnswer(sid: string, carted: boolean) {
  await call(sid, "incoming");
  if (carted) await updateSession(sid, { outcome: "carted" });
  // bookings key 9 = line 8; Tuesday 9 PM: the schools line does not ring, so straight to its voicemail (as no answer)
  const r = await call(sid, "ring", {}, { k: "8" });
  expect(r).toContain("voicemail?x=8");
  const g = await call(sid, "voicemail", {}, { x: "8" });
  expect(g).toContain("vm-greeting-key");
  await call(sid, "vm-greeting-key", { Digits: "" }, { x: "8", g: "vm_after_hours" }); // the greeting ended: the tone
  await call(sid, "vm-recorded", { Digits: "hangup" }, { b: "1", x: "8" }); // hung up at the tone, nothing recorded
  await handleCallStatus(sid, "completed");
  return h.alerts.filter((a) => a.callSid === sid);
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("ringTargets8", "Rivky | +18455550188 | 20");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T02:00:00Z")); // Tue Dec 1, 9:00 PM ET
});

describe("D-phone-3: missed-call alert for a caller with a cart who reached voicemail", () => {
  it("control: no cart, hung up at the tone: one alert", async () => {
    expect((await schoolsNoAnswer("CAdp3a", false)).map((a) => a.how)).toEqual(["voicemail_no_message"]);
  });
  it("with items in the cart, same call: one alert too", async () => {
    // FAILS on current code: no alert (outcome stays "carted", last step vm-recorded)
    expect((await schoolsNoAnswer("CAdp3b", true)).map((a) => a.how)).toEqual(["voicemail_no_message"]);
  });
  it("V7 (14:58 deep check): a caller with a cart hears customer service closed, presses star (bookings menu), keeps booking and hangs up: no 'reached voicemail' alert", async () => {
    const sid = "CAdp3c";
    await call(sid, "incoming");
    await updateSession(sid, { outcome: "carted" });
    await call(sid, "cs-closed");
    await call(sid, "cs-closed-key", { Digits: "*" });
    await call(sid, "book");
    await handleCallStatus(sid, "completed");
    expect(h.alerts.filter((a) => a.callSid === sid && a.how === "voicemail_no_message")).toEqual([]); // before: one false alert
  });
});
