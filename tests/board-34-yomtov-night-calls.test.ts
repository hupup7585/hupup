import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Board item 34, the phone side (Abraham, Nov 30, 2026, 12:53 AM ET, final): the evening after a weekday Yom Tov ends is
 * exactly like Saturday night after Shabbos for customer service on the phone. Simulated calls to customer service
 * (bookings key 0 / ring k=4) with Saturday night's hours set in Admin (8-11 PM): after the last day of Pesach (Thursday
 * Apr 29, 2027) and after Yom Kippur (Monday Oct 11, 2027) the line rings in Saturday night's hours, as on a Saturday
 * night, and never while Yom Tov is still on or between two Yom Tov days. With Saturday night closed (the default) the
 * Yom Tov night is closed too, while a normal Thursday keeps its own evening hours.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { handleVoice } from "@/lib/ivr/flow";
import { ensureSession } from "@/lib/ivr/session";
import { bookingLock } from "@/lib/jewish-calendar";
import { getSettings, saveSetting } from "@/lib/settings";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
/** A New York wall time (EST/EDT from the date itself). */
function ny(local: string): Date {
  for (const off of ["-04:00", "-05:00"]) {
    const t = new Date(`${local}${off}`);
    if (t.toLocaleString("sv-SE", { timeZone: "America/New_York" }).replace(" ", "T").slice(0, 16) === local.slice(0, 16)) return t;
  }
  throw new Error(local);
}
const say = (xml: string) => [...xml.matchAll(/<Say[^>]*>([^<]*)<\/Say>/g)].map((m) => m[1]).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
let n = 0;
async function ring(when: Date) {
  at(when);
  const sid = `CAb34${++n}`;
  const from = `+184555509${String(n).padStart(2, "0")}`;
  await ensureSession(sid, from);
  return handleVoice({ action: "ring", query: new URLSearchParams("k=4"), body: { CallSid: sid }, callSid: sid, from });
}
async function saturdayNight(win: { from: string; to: string } | null) {
  const { defaultHours } = await import("@/lib/hours-schedule");
  const h = defaultHours((await getSettings()) as never);
  const day = win ? { closed: false, windows: [win] } : { closed: true, windows: [] };
  h.lines.cs.schedule.days["6"] = day;
  for (const g of h.groups) if (g.members.includes("cs")) g.schedule.days["6"] = day;
  await saveSetting("hoursSchedules", JSON.stringify(h), null);
}
const rings = (xml: string) => /<Dial\b/.test(xml) && say(xml).includes("We are connecting you to our customer service.");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
afterAll(async () => {
  await saveSetting("hoursSchedules", "", null);
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("Board 34: customer service on the night a weekday Yom Tov ends = Saturday night (simulated calls)", () => {
  it("Saturday night 8-11 PM set: after Pesach (Thu Apr 29, 2027) 10:30 PM rings, as on Saturday night May 1; 11:30 PM voicemail", async () => {
    await saturdayNight({ from: "20:00", to: "23:00" });
    expect(rings(await ring(ny("2027-04-29T22:30")))).toBe(true);
    expect(rings(await ring(ny("2027-05-01T22:30")))).toBe(true); // a Saturday night: the same
    expect(redirect(await ring(ny("2027-04-29T23:30")))).toBe("voicemail?x=4");
    expect(redirect(await ring(ny("2027-05-01T23:30")))).toBe("voicemail?x=4");
  });
  it("one minute before Yom Tov ends, and between the 7th and 8th day: voicemail (never during Yom Tov)", async () => {
    await saturdayNight({ from: "19:00", to: "23:00" });
    const s = await getSettings();
    const end = bookingLock(ny("2027-04-29T20:00"), s as never).opensAt!;
    expect(redirect(await ring(new Date(end.getTime() - 60_000)))).toBe("voicemail?x=4");
    expect(rings(await ring(new Date(end.getTime() + 60_000)))).toBe(true);
    expect(redirect(await ring(ny("2027-04-28T22:30")))).toBe("voicemail?x=4"); // the 8th day follows
  });
  it("after Yom Kippur (Mon Oct 11, 2027) 10:30 PM rings in Saturday night's hours", async () => {
    await saturdayNight({ from: "20:00", to: "23:00" });
    expect(rings(await ring(ny("2027-10-11T22:30")))).toBe(true);
  });
  it("Saturday night closed (the default): the Yom Tov night is closed too; a normal Thursday keeps its own evening hours", async () => {
    await saturdayNight(null);
    expect(redirect(await ring(ny("2027-04-29T21:30")))).toBe("voicemail?x=4");
    expect(redirect(await ring(ny("2027-05-01T21:30")))).toBe("voicemail?x=4");
    expect(rings(await ring(ny("2027-05-06T21:30")))).toBe(true); // Thursday May 6: its own 7:30-10 PM
  });
});

describe("P22 alternative: lines that ring with no connecting line (Admin transferLineSilentLines)", () => {
  it("empty (today) says the line; listing line 4 rings straight away with no words", async () => {
    await saturdayNight({ from: "20:00", to: "23:00" });
    expect(rings(await ring(ny("2027-05-01T22:30")))).toBe(true);
    await saveSetting("transferLineSilentLines", "4", null);
    const xml = await ring(ny("2027-05-01T22:30"));
    expect(/<Dial\b/.test(xml)).toBe(true);
    expect(say(xml)).not.toContain("connecting you");
    await saveSetting("transferLineSilentLines", "", null);
  });
});

describe("P22 audit: only ringing lines are accepted", () => {
  it("line numbers that ring; a menu key or another number is refused with a clear message", async () => {
    const { configDef, validateConfig, SILENT_LINE_KEYS } = await import("@/lib/config-registry");
    const { RING_KEYS } = await import("@/lib/ivr/routing");
    expect([...SILENT_LINE_KEYS].sort()).toEqual([...RING_KEYS].sort());
    const def = configDef("transferLineSilentLines")!;
    expect(validateConfig(def, "").ok).toBe(true);
    expect(validateConfig(def, "4\n0").ok).toBe(true);
    const bad = validateConfig(def, "3");
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).toContain("Main menu key 3 rings line 4");
  });
});
