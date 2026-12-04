import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #3, hours by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): key 7 reads today's hours and
 * the next open day from the Hours page. Off by default (key 7 stays the recording); the lines are drafts, and until
 * they are approved key 7 plays the recording as today. Simulated calls through handleVoice.
 */
const h = vi.hoisted(() => ({ waiting: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { HOURS_TODAY_LINES } = await import("@/lib/ivr/hours-today");
  // the lines as if Abraham approved them (they stay drafts in the code until he does)
  return {
    ...real,
    loadPromptOverrides: async () => Object.fromEntries(HOURS_TODAY_LINES.filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])),
  };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice, spokenDate } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { easternAt, HOURS_TODAY_LINES, hoursToday, hoursTodayParts, openWindows, windowsWords } from "@/lib/ivr/hours-today";
import { lineOpen, loadHours } from "@/lib/hours-schedule";

const SID = "CAidea03";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550303" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
let s: Record<string, unknown>;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  s = (await getSettings()) as Record<string, unknown>;
  await call("incoming");
});

describe("idea #3: hours by phone", () => {
  it("is off: key 7 starts on the recording; customer service hours; next day always; every line a draft", () => {
    expect(SETTING_DEFAULTS.key7HoursSource).toBe("recording");
    expect(SETTING_DEFAULTS.phoneHoursTodayLine).toBe("cs");
    expect(SETTING_DEFAULTS.phoneHoursNextWhen).toBe("always");
    for (const k of HOURS_TODAY_LINES) expect((PROMPTS[k] as { pending?: boolean }).pending).toBe(true);
    for (const k of HOURS_TODAY_LINES) expect(PROMPTS[k].text).not.toMatch(/\b\w+'(t|s|re|ll|ve|d)\b/i);
  });

  it("easternAt gives the Eastern clock time in winter and summer", () => {
    expect(easternAt("2026-12-07", 9 * 60).toISOString()).toBe("2026-12-07T14:00:00.000Z");
    expect(easternAt("2026-07-06", 9 * 60).toISOString()).toBe("2026-07-06T13:00:00.000Z");
  });

  it("today's windows match exactly when the line rings (open at each start, closed just before)", () => {
    const data = loadHours(s as never);
    for (const line of ["cs", "office"] as const) {
      const ws = openWindows(s, line, "2026-12-07"); // a Monday
      expect(ws.length).toBeGreaterThan(0);
      for (const w of ws) {
        expect(lineOpen(data, line, easternAt("2026-12-07", w.from), s as never)).toBe(true);
        expect(lineOpen(data, line, easternAt("2026-12-07", w.to - 15), s as never)).toBe(true);
        if (w.from > 0) expect(lineOpen(data, line, easternAt("2026-12-07", w.from - 15), s as never)).toBe(false);
      }
    }
  });

  it("Shabbos day: closed today, the next open day is after Shabbos", () => {
    const r = hoursToday(s, "office", easternAt("2026-12-05", 12 * 60)); // Saturday noon
    expect(r.today).toEqual([]);
    expect(r.stillOpenToday).toBe(false);
    expect(r.next!.iso >= "2026-12-05").toBe(true);
    const parts = hoursTodayParts(r, s, spokenDate);
    expect(parts[0][0]).toBe("hours_today_closed");
    expect(parts[1][0]).toBe("hours_next_open");
    expect(parts[1][1].day).toMatch(/^(Saturday|Sunday), December/);
  });

  it("open later today: today's hours, and the next open day always (or not, with Only When Closed)", () => {
    const r = hoursToday(s, "cs", easternAt("2026-12-07", 6 * 60)); // Monday 6 AM
    expect(r.stillOpenToday).toBe(true);
    expect(hoursTodayParts(r, s, spokenDate).map((p) => p[0])).toEqual(["hours_today_open", "hours_next_open"]);
    expect(hoursTodayParts(r, { ...s, phoneHoursNextWhen: "when_closed" }, spokenDate).map((p) => p[0])).toEqual(["hours_today_open"]);
    expect(hoursTodayParts(r, s, spokenDate)[0][1].windows).toBe(windowsWords(r.today));
  });

  it("after closing: closed for the rest of today, then the next open day (both When settings)", () => {
    const r = hoursToday(s, "cs", easternAt("2026-12-07", 23 * 60 + 45)); // Monday 11:45 PM
    expect(r.today.length).toBeGreaterThan(0);
    expect(r.stillOpenToday).toBe(false);
    for (const when of ["always", "when_closed"]) expect(hoursTodayParts(r, { ...s, phoneHoursNextWhen: when }, spokenDate).map((p) => p[0])).toEqual(["hours_today_done", "hours_next_open"]);
  });

  it("windows in words: no dash, 'from ... to ...', joined with 'and'", () => {
    expect(windowsWords([{ from: 11 * 60, to: 14 * 60 }, { from: 19 * 60 + 30, to: 22 * 60 }])).toBe("from 11 AM to 2 PM and from 7:30 PM to 10 PM");
    expect(windowsWords([{ from: 20 * 60, to: 24 * 60 }])).toBe("from 8 PM to midnight");
  });

  it("simulated call, recording (default): key 7 plays the recording as today", async () => {
    await set("key7HoursSource", "recording");
    const xml = await call("hours");
    expect(said(xml)[0]).toBe(PROMPTS.key7_cs_hours.text);
  });

  it("simulated call, today_next with a line waiting for Abraham: still the recording", async () => {
    h.waiting = ["hours_next_open"];
    await set("key7HoursSource", "today_next");
    const xml = await call("hours");
    expect(said(xml)[0]).toBe(PROMPTS.key7_cs_hours.text);
    h.waiting = [];
  });

  it("simulated call, today_next approved: today's line, then the menu; no recording", async () => {
    await set("key7HoursSource", "today_next");
    const xml = await call("hours");
    const text = said(xml).join(" ");
    expect(text).not.toContain(PROMPTS.key7_cs_hours.text);
    expect(text).toMatch(/Today, we are open from|We are closed today\.|We are closed for the rest of today\./);
    expect(xml).toMatch(/\/api\/voice\/menu<\/Redirect>/);
  });

  it("simulated call, today_next_full with office hours: the weekly office hours follow", async () => {
    await set("key7HoursSource", "today_next_full");
    await set("phoneHoursTodayLine", "office");
    const xml = await call("hours");
    expect(said(xml).length).toBeGreaterThan(2);
    await set("key7HoursSource", "recording");
    await set("phoneHoursTodayLine", "cs");
  });
});
