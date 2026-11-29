import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check T14 / U6 (website session on the phone board, Nov 29, 2026): the night after a weekday Yom Tov, customer
 * service's own evening hours (7:30-10 PM) apply once Yom Tov is over by the clock, as Saturday night does after
 * Shabbes. Before, the whole Yom Tov date stayed closed (hours-schedule.ts `if (info.closed) return false`), so the
 * call went to the closed menu and voicemail. Never open while Yom Tov, a second day or Shabbes is still on.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { SETTING_DEFAULTS } from "@/lib/settings";
import { bookingLock } from "@/lib/jewish-calendar";
import { lineOpen, loadHours } from "@/lib/hours-schedule";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const s = SETTING_DEFAULTS as never;
const h = loadHours(s);
const ny = (local: string) => new Date(`${local}-04:00`); // all dates below are in daylight time
const cs = (at: Date) => lineOpen(h, "cs", at, s);
const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(ny("2027-04-26T12:00:00"));
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("night after a weekday Yom Tov (deep check T14 / U6)", () => {
  it("last day of Pesach (Thursday Apr 29, 2027): closed 1 minute before Yom Tov ends, open 1 minute after, inside 7:30-10 PM", () => {
    const end = bookingLock(ny("2027-04-29T20:00:00"), s).opensAt!;
    expect(end.getTime()).toBeGreaterThan(ny("2027-04-29T19:30:00").getTime()); // ends inside the evening hours
    expect(cs(new Date(end.getTime() - 60_000))).toBe(false);
    expect(cs(new Date(end.getTime() + 60_000))).toBe(true);
    expect(cs(ny("2027-04-29T21:59:00"))).toBe(true);
    expect(cs(ny("2027-04-29T22:01:00"))).toBe(false); // the line's own end, as any Thursday
    expect(cs(ny("2027-05-06T21:30:00"))).toBe(true); // a normal Thursday, the same
  });
  it("never during Yom Tov: the day itself, the night between two Yom Tov days, Yom Tov into Shabbes", () => {
    expect(cs(ny("2027-04-29T12:30:00"))).toBe(false); // Yom Tov day, customer service's noon hours
    expect(cs(ny("2027-04-28T21:30:00"))).toBe(false); // 7th day night: the 8th day follows
    expect(cs(ny("2027-10-02T21:30:00"))).toBe(false); // Rosh Hashanah day 1 (Saturday) night: day 2 follows
    expect(cs(ny("2027-06-11T21:30:00"))).toBe(false); // Shavuos Friday: Shabbes follows
  });
  it("Yom Kippur (Monday Oct 11, 2027), Rosh Hashanah day 2 and Simchas Torah (Sundays): open in the evening hours once over", () => {
    for (const d of ["2027-10-11", "2027-10-03", "2027-10-24"]) {
      expect(cs(ny(`${d}T21:30:00`)), d).toBe(true);
      expect(cs(ny(`${d}T12:30:00`)), d).toBe(false);
    }
  });
  it("whole simulated call, Thursday Apr 29, 2027, 9:30 PM: bookings key 0 rings customer service (not the closed menu)", async () => {
    at(ny("2027-04-29T21:30:00"));
    const r = await simulateCall({ sid: "CAt14open", from: "+18455550931", keys: ["1", "0", null, null, null] });
    expect(r.problems, transcript(r)).toEqual([]);
    const actions = r.steps.map((x) => x.action);
    expect(actions, transcript(r)).not.toContain("cs-closed");
    expect(r.steps.some((x) => /<Dial\b/.test(x.xml)), transcript(r)).toBe(true);
  });
  it("whole simulated call 1 minute before Yom Tov ends: the closed menu, then voicemail (as before)", async () => {
    const end = bookingLock(ny("2027-04-29T20:00:00"), s).opensAt!;
    at(new Date(end.getTime() - 60_000));
    const r = await simulateCall({ sid: "CAt14closed", from: "+18455550932", keys: ["1", "0", null, null, null] });
    expect(r.problems, transcript(r)).toEqual([]);
    const actions = r.steps.map((x) => x.action);
    expect(actions, transcript(r)).not.toContain("cs-ring");
    expect(r.steps.some((x) => /<Dial\b/.test(x.xml)), transcript(r)).toBe(false);
  });
});
