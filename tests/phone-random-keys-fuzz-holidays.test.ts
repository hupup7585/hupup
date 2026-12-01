import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Random-key phone fuzz at holiday moments (deep check Nov 30, 2026; same driver as phone-random-keys-fuzz, website session Nov 29): many simulated calls with random keys and no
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

// Deep check Nov 30: the same random calls at the moments the newest rules touch (decisions 38 / 47 Chanukah and Chol
// Hamoed pricing and offers, items 23 / 34 Yom Tov nights and the payment link, item 24 Mutze Shabbes)
const MOMENTS: [string, string][] = [
  ["Chanukah Tuesday noon (Dec 8, 2026)", "2026-12-08T17:00:00Z"],
  ["Chanukah Friday 11 AM (Dec 11, 2026)", "2026-12-11T16:00:00Z"],
  ["Chanukah Motzei Shabbes 8:30 PM (Dec 12, 2026)", "2026-12-13T01:30:00Z"],
  ["Erev Pesach 8 PM, after the cut-off (Apr 21, 2027)", "2027-04-22T00:00:00Z"],
  ["Chol Hamoed Pesach Friday 11 AM (Apr 23, 2027)", "2027-04-23T15:00:00Z"],
  ["Last day of Pesach 10:30 PM, after Yom Tov (Apr 29, 2027)", "2027-04-30T02:30:00Z"],
  ["Yom Kippur night 10:30 PM, after Yom Tov (Oct 11, 2027)", "2027-10-12T02:30:00Z"],
  ["Sukkos Chol Hamoed Tuesday noon (Oct 19, 2027)", "2027-10-19T16:00:00Z"],
];
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "*", "#", null, null, "1", "1", "0119", "0125", "12", "say:Yossi Friedman", "say:Forest Road"];
let seed = 12345;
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

describe.skip("customer service closed, no key (in phone-random-keys-fuzz)", () => {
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
        const sid = `CAfzh${name.replace(/\W/g, "")}${i}`;
        const r = await simulateCall({ sid, from: `+18455${String(500000 + Math.floor(rnd() * 99999)).padStart(6, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 5000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
        if (r.problems.length || !["hangup", "script_done"].includes(r.ended)) bad.push(`${sid} keys=${JSON.stringify(keys)} ended=${r.ended} problems=${r.problems.join(" | ")}\n${transcript(r).slice(-1500)}`);
      }
      expect(bad, bad.slice(0, 3).join("\n\n")).toEqual([]);
    }, 600_000);
  }
});
