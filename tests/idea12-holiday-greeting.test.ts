import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #12, holiday greetings (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): already built, the closed
 * greetings on Shabbos and Yom Tov; new, a wish for the day after the greeting on open holiday days. Simulated calls.
 */
const h = vi.hoisted(() => ({ waiting: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { HOLIDAY_LINE } = await import("@/lib/ivr/holiday-greeting");
  return { ...real, loadPromptOverrides: async () => Object.fromEntries(Object.values(HOLIDAY_LINE).filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { HOLIDAY_DAYS, HOLIDAY_LINE, holidayDays, holidayGreetingLine } from "@/lib/ivr/holiday-greeting";

const pinned = process.env.HUP_CALENDAR_NOW;
const call = (sid: string) => handleVoice({ action: "menu", query: new URLSearchParams({ first: "1" }), body: { CallSid: sid }, callSid: sid, from: "+18455551212" });
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
const ON = { phoneHolidayGreeting: "after_greeting" };

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
afterAll(() => {
  process.env.HUP_CALENDAR_NOW = pinned;
});

describe("idea #12: holiday wish after the greeting", () => {
  it("is off with every day chosen; every line a draft, spoken Shabbes, no contractions", () => {
    expect(SETTING_DEFAULTS.phoneHolidayGreeting).toBe("off");
    expect(SETTING_DEFAULTS.phoneHolidayGreetingDays.split(",")).toEqual([...HOLIDAY_DAYS]);
    for (const k of Object.values(HOLIDAY_LINE)) {
      const p = PROMPTS[k as keyof typeof PROMPTS] as { pending?: boolean; text: string };
      expect(p.pending).toBe(true);
      expect(p.text).not.toMatch(/\b\w+'(t|s|re|ll|ve|d)\b|Shabbos/i);
    }
  });

  it("days by the Jewish calendar (Chanukah 2026, Purim, Erev Pesach, Chol Hamoed, Lag BaOmer 2027)", () => {
    expect(holidayDays("2026-12-06")).toEqual(["chanukah"]);
    expect(holidayDays("2026-12-11")).toEqual(["chanukah", "erev_shabbes"]);
    expect(holidayDays("2026-12-05")).toEqual([]); // Shabbos: the closed greeting
    expect(holidayDays("2026-12-14")).toEqual([]);
    expect(holidayDays("2027-03-23")).toEqual(["purim"]);
    expect(holidayDays("2027-04-21")).toEqual(["erev_yomtov"]);
    expect(holidayDays("2027-04-22")).toEqual([]); // Yom Tov: closed
    expect(holidayDays("2027-04-25")).toEqual(["chol_hamoed"]);
    expect(holidayDays("2027-05-25")).toEqual(["lag_baomer"]);
  });

  it("one line: the first chosen day; off or not chosen = none", () => {
    expect(holidayGreetingLine(ON, "2026-12-11")).toBe("holiday_chanukah");
    expect(holidayGreetingLine({ ...ON, phoneHolidayGreetingDays: "erev_shabbes" }, "2026-12-11")).toBe("holiday_erev_shabbes");
    expect(holidayGreetingLine({ ...ON, phoneHolidayGreetingDays: "purim" }, "2026-12-11")).toBeNull();
    expect(holidayGreetingLine({}, "2026-12-11")).toBeNull();
    expect(holidayGreetingLine(ON, "2026-12-14")).toBeNull();
  });

  it("simulated call on a Chanukah weekday: off = the greeting only; on = the wish after it", async () => {
    process.env.HUP_CALENDAR_NOW = "2026-12-08T17:00:00Z"; // Tuesday, Chanukah
    await set("phoneHolidayGreeting", "off");
    expect(await call("CAhol1")).not.toMatch(/We wish you a freilichen/);
    await set("phoneHolidayGreeting", "after_greeting");
    const xml = await call("CAhol2");
    expect(xml.indexOf("We wish you a freilichen Hanukkah!")).toBeGreaterThan(xml.indexOf(PROMPTS.greeting.text)); // the voice says "Hanukkah" (pronunciation list)
  });

  it("simulated call: a wish still waiting for Abraham is never played", async () => {
    h.waiting = ["holiday_chanukah"];
    expect(await call("CAhol3")).not.toMatch(/We wish you/);
    h.waiting = [];
    process.env.HUP_CALENDAR_NOW = "2026-12-14T17:00:00Z"; // Monday after Chanukah
    expect(await call("CAhol4")).not.toMatch(/We wish you/);
    await set("phoneHolidayGreeting", "off");
  });
});
