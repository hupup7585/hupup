import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Random-key phone fuzz (website session, Nov 29, 2026, read-only check): many simulated calls with random keys and no
   keys at several moments of the week; the call driver flags a crash (tech_error), a dead end or a loop. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const MOMENTS: [string, string][] = [
  ["Tuesday noon", "2027-01-12T17:00:00Z"],
  ["Tuesday 4 PM (after the same-day cut-off)", "2027-01-12T21:00:00Z"],
  ["Tuesday 11 PM (after hours)", "2027-01-13T04:00:00Z"],
  ["Friday 11 AM", "2027-01-15T16:00:00Z"],
  ["Friday 4:25 PM (after the Shabbes cut-off)", "2027-01-15T21:25:00Z"],
  ["Shabbes noon", "2027-01-16T17:00:00Z"],
  ["Motzei Shabbes 7:30 PM", "2027-01-17T00:30:00Z"],
  ["Sunday 10 AM", "2027-01-17T15:00:00Z"],
  // holiday weeks (Pesach 2027, Chanukah 2026; added Nov 29, 2026)
  ["Erev Pesach noon (Wednesday)", "2027-04-21T16:00:00Z"],
  ["Erev Pesach 7:30 PM (Yom Tov)", "2027-04-21T23:30:00Z"],
  ["Pesach day 1 noon (Thursday)", "2027-04-22T16:00:00Z"],
  ["Chol Hamoed noon (Monday)", "2027-04-26T16:00:00Z"],
  ["Night after the last day of Pesach 9:30 PM (Thursday)", "2027-04-30T01:30:00Z"],
  ["Chanukah Friday 11 AM", "2026-12-11T16:00:00Z"],
  // item 34 (the night a weekday Yom Tov ends = Saturday night): the cut-off before the last days and the reopen minutes
  ["Erev the 7th day of Pesach 7:25 PM (Tuesday, after the cut-off)", "2027-04-27T23:25:00Z"],
  ["Last day of Pesach 8:58 PM (Thursday, just before the phone reopens)", "2027-04-30T00:58:00Z"],
  ["Last day of Pesach 9:05 PM (Thursday, just after the phone reopens)", "2027-04-30T01:05:00Z"],
  // Yom Tov into Shabbos and Shabbos into Yom Tov (added Dec 1, 2026): Shavuos 2027 Fri-Sat, Rosh Hashana 2027 Sat-Sun
  ["Erev Shavuos noon (Thursday)", "2027-06-10T16:00:00Z"],
  ["Shavuos day 2 = Shabbos noon", "2027-06-12T16:00:00Z"],
  ["Night after Shavuos and Shabbos 9:45 PM", "2027-06-13T01:45:00Z"],
  ["Sunday after Shavuos 10 AM", "2027-06-13T14:00:00Z"],
  ["Rosh Hashana day 1 = Shabbos noon", "2027-10-02T16:00:00Z"],
  ["Night after Rosh Hashana 8:30 PM (Sunday)", "2027-10-04T00:30:00Z"],
];
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "*", "#", null, null, "1", "1", "0119", "0125", "12", "say:Yossi Friedman", "say:Forest Road"];
let seed = Number(process.env.FUZZ_SEED ?? 12345); // FUZZ_SEED: another set of random calls
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(MOMENTS[0][1]));
  process.env.HUP_CALENDAR_NOW = MOMENTS[0][1];
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("customer service closed, no key (always on)", () => {
  it("bookings key 0 after hours, no key at the closed menu: the voicemail tone, then the message is saved (no dead end)", async () => {
    vi.setSystemTime(new Date("2027-01-13T04:00:00Z")); // Tuesday 11 PM
    process.env.HUP_CALENDAR_NOW = "2027-01-13T04:00:00Z";
    const r = await simulateCall({ sid: "CAfzcsclosed", from: "+18455550901", keys: ["1", "0", null, null, null] });
    expect(r.problems, transcript(r)).toEqual([]);
    const actions = r.steps.map((s) => s.action);
    expect(actions, transcript(r)).toContain("cs-closed");
    expect(actions, transcript(r)).toContain("vm-recorded");
  });
});

/** Set FUZZ_CALLS (for example 200) to run the random calls; off in the normal test run. */
const N = Number(process.env.FUZZ_CALLS ?? 0);
describe.skipIf(!N)("random keys", () => {
  for (const [name, iso] of MOMENTS) {
    it(name, async () => {
      const bad: string[] = [];
      for (let i = 0; i < N; i++) {
        vi.setSystemTime(new Date(iso));
        process.env.HUP_CALENDAR_NOW = iso;
        const keys = Array.from({ length: 6 + Math.floor(rnd() * 30) }, () => pick(KEYS));
        const sid = `CAfz${name.replace(/\W/g, "")}${i}`;
        const r = await simulateCall({ sid, from: `+18455${String(500000 + Math.floor(rnd() * 99999)).padStart(6, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 5000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
        if (r.problems.length || !["hangup", "script_done"].includes(r.ended)) bad.push(`${sid} keys=${JSON.stringify(keys)} ended=${r.ended} problems=${r.problems.join(" | ")}\n${transcript(r).slice(-1500)}`);
      }
      expect(bad, bad.slice(0, 3).join("\n\n")).toEqual([]);
    }, 600_000);
  }
});
