import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 15:00 C3: a caller silent after the voicemail beep was hung up with no word: nothing followed the
 * <Record>, and Twilio skips the action for an empty recording, so the approved "We did not receive a message" step
 * (vm-none) never played. Staff voicemail-by-phone recordings likewise ended the call (a silent forward note dropped
 * the forward).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550634" });

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T02:00:00Z")); // Tue Dec 1, 9:00 PM ET
});

describe("C3: silence after the voicemail beep goes to 'We did not receive a message'", () => {
  it("the greeting's tone: <Record> is followed by a redirect to vm-none", async () => {
    await call("CAc3a", "incoming");
    const r = await call("CAc3a", "vm-greeting-key", { Digits: "" }, { x: "8", g: "vm_after_hours" });
    expect(r).toContain("<Record");
    const after = r.slice(r.indexOf("<Record"));
    expect(after).toMatch(/<Redirect[^>]*>[^<]*vm-none/);
  });
  it("press 3 to record again: the same", async () => {
    await call("CAc3b", "incoming");
    const r = await call("CAc3b", "vm-none-choice", { Digits: "3" }, { b: "1", x: "8" });
    expect(r.slice(r.indexOf("<Record"))).toMatch(/<Redirect[^>]*>[^<]*vm-none/);
  });
});
