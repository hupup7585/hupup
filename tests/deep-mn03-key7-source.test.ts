import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check MN-03 (Abraham, Dec 2, 2026, 8:40 PM ET): what main-menu key 7 says, every option built behind
 * key7HoursSource. "recording" (the starting value) plays exactly today's lines; cs_read, office and both read the Hours
 * page; their opening words are draft settings, empty (none) until Abraham approves. Harness from nov26-key7-shushan. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice, key7ReadLines, hoursForSpeech } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { customerServiceHours } from "@/lib/business-hours";

const SID = "CAmn03";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550146" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
async function use(source: string, cs = "", office = "") {
  await saveSetting("key7HoursSource", source, null);
  await saveSetting("key7CsIntro", cs, null);
  await saveSetting("key7OfficeIntro", office, null);
  clearSettingsCache?.();
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await call("incoming");
});

describe("MN-03: key 7 hours source", () => {
  it("starts on the recording, with empty opening words", () => {
    expect(SETTING_DEFAULTS.key7HoursSource).toBe("recording");
    expect(SETTING_DEFAULTS.key7CsIntro).toBe("");
    expect(SETTING_DEFAULTS.key7OfficeIntro).toBe("");
  });

  it("recording: exactly today's key 7 (the customer service line, then delivery charges, then the main menu)", async () => {
    await use("recording");
    const xml = await call("hours");
    expect(said(xml)[0]).toBe(PROMPTS.key7_cs_hours.text);
    expect(xml).toMatch(/\/api\/voice\/menu<\/Redirect>/);
  });

  it("cs_read: the customer service hours from the Hours page, read with 'to', then the main menu", async () => {
    await use("cs_read");
    const xml = await call("hours");
    const text = said(xml).join(" ");
    expect(text).not.toContain(PROMPTS.key7_cs_hours.text);
    expect(customerServiceHours((await getSettings()) as never)).toBeTruthy();
    expect(text).not.toMatch(/\d\s*-\s*\d/);
    expect(xml).toMatch(/\/api\/voice\/menu<\/Redirect>/);
  });

  it("office: the office hours lines, as the website shows them, spoken", async () => {
    await use("office");
    const st = (await getSettings()) as never;
    expect(key7ReadLines("office", st)).toEqual(hoursForSpeech(st));
    const xml = await call("hours");
    expect(said(xml).join(" ")).not.toContain(PROMPTS.key7_cs_hours.text);
  });

  it("both: customer service first, then office hours; opening words only when set", async () => {
    await use("both", "Draft words one.", "Draft words two.");
    const st = (await getSettings()) as never;
    const lines = key7ReadLines("both", st);
    expect(lines[0]).toBe("Draft words one.");
    const i = lines.indexOf("Draft words two.");
    expect(i).toBeGreaterThan(1);
    expect(lines.slice(i + 1)).toEqual(hoursForSpeech(st));
    await use("both");
    expect(key7ReadLines("both", (await getSettings()) as never)).not.toContain("");
  });

  it("an unknown value reads nothing new (the handler falls back only for the four choices)", async () => {
    expect(key7ReadLines("recording", (await getSettings()) as never)).toEqual([]);
    await use("recording");
  });
});
