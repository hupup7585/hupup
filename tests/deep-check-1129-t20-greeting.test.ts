import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T20: a line that rings after office hours (key 6, delivery, rings until 10:30 PM) and was not answered: the caller heard "connecting you to our team", then "our office is closed".
   Now that line's voicemail plays the standard greeting while the line itself is in its ringing hours; once the line
   does not ring either, the after-hours greeting as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { officeOpenNow } from "@/lib/business-hours";
import { getSettings } from "@/lib/settings";

const SID = "CAt20";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550620" });
const greeting = (xml: string) => xml.match(/g=([a-z0-9_]+)/)?.[1];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("ringTargets6", "Moshe | +18455550124 | 25");
  await saveSetting("ringAfterHours6" as never, true as never); // the Owner turned on after-hours ringing for key 6
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  await call("incoming");
});

describe("deep check Nov 29 T20", () => {
  it("key 6 at 9 PM on a Tuesday: the line rings (office closed), and its voicemail greeting is the standard one", async () => {
    vi.setSystemTime(new Date("2026-12-02T02:00:00Z")); // Tue 9:00 PM ET
    expect(officeOpenNow(new Date(), await getSettings())).toBe(false);
    expect(await call("ring", {}, { k: "6" })).toContain("<Dial");
    const xml = await call("voicemail", {}, { x: "6" });
    expect(greeting(xml) ?? xml).toMatch(/^vm_greeting$|vm_greeting/);
    expect(xml).not.toMatch(/vm_after_hours|vm_closed/);
  });
  it("key 6 at 11:00 PM (the line does not ring either): the after-hours greeting as before", async () => {
    vi.setSystemTime(new Date("2026-12-02T04:00:00Z")); // Tue 11:00 PM ET
    const xml = await call("voicemail", {}, { x: "6" });
        expect(xml).toMatch(/vm_after_hours|vm_closed/);
  });
});
