import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 (D-phone-2, temporary): T20 is fixed only while the line's own box is on. A line that rings
   after office hours (key 6, delivery, until 10:30 PM) whose own box is switched off falls back to Main (Batch 3 item
   26b); the voicemail step then sets x = null before choosing the greeting, so the caller who just heard "connecting
   you" gets "our office is closed" again (the T20 defect). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { boxForKey, mainBox } from "@/lib/voicemail";

const SID = "CAdp2";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550621" });
const greeting = (xml: string) => xml.match(/g=([a-z0-9_]+)/)?.[1];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("ringTargets6", "Moshe | +18455550124 | 25");
  await saveSetting("ringAfterHours6" as never, true as never);
  await mainBox();
  const b6 = await boxForKey("6", "Delivery and Pickup");
  await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, b6.id));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  await call("incoming");
});

describe("D-phone-2: T20 with the line's own box switched off", () => {
  it("key 6 at 9 PM on a Tuesday (line rings, office closed), box 6 off: Main takes the message with the standard greeting", async () => {
    vi.setSystemTime(new Date("2026-12-02T02:00:00Z")); // Tue 9:00 PM ET
    expect(await call("ring", {}, { k: "6" })).toContain("<Dial");
    const xml = await call("voicemail", {}, { x: "6" });
    // FAILS on current code: g=vm_after_hours ("our office is closed") right after "connecting you"
    expect(greeting(xml)).toBe("vm_greeting");
  });
});
