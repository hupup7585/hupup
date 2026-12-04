import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 3I (Abraham, Dec 2, 2026): key 7 has its own screen with its lines and a combined slot. With no combined
   recording chosen, key 7 plays exactly as today; once one is chosen (and still matches its lines), it plays instead. */
const h = vi.hoisted(() => ({ overrides: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { MENU_COMBOS, PROMPTS, RETIRED_PROMPTS, type PromptKey } from "@/lib/ivr/prompts";

const SID = "CAkey7";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550177" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const plays = (xml: string) => [...xml.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1]);
const T = (k: string) => PROMPTS[k as PromptKey].text;

describe("Key 7 combined recording", () => {
  beforeAll(async () => { await (await import("@/lib/settings")).saveSetting("key7DeliveryFromPieces" as never, false as never); }); // key 7 before P15 (Dec 3, 2026); P15 has its own test
  it("the slot covers today's two lines and its words are those lines", () => {
    expect(MENU_COMBOS.hours).toEqual(["key7_cs_hours", "delivery_charges"]);
    expect(RETIRED_PROMPTS.has("whole_hours")).toBe(false);
    expect(T("whole_hours")).toBe(`${T("key7_cs_hours")} ${T("delivery_charges")}`);
  });
  it("nothing chosen: key 7 plays its two lines, as today", async () => {
    h.overrides = {};
    await call("incoming");
    const xml = await call("hours");
    expect(said(xml)).toEqual([T("key7_cs_hours"), T("delivery_charges")]);
  });
  it("a combined recording chosen: it plays instead of the two lines", async () => {
    h.overrides = { whole_hours: { recordingId: 701 } };
    const xml = await call("hours");
    expect(said(xml)).toEqual([]);
    expect(plays(xml).filter((u) => /701/.test(u))).toHaveLength(1);
    h.overrides = {};
  });
});
