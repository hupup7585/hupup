import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * MN-04 (owner options, Dec 3, 2026): how main-menu keys 2 and 6 treat an attraction list the Owner changed
 * (attractionMenuWordsMode). as_today (default) = the list once the menu line's words say it; none = an added attraction
 * never offered; draft_voice = suggested words in the computer voice until recorded; approved_only = only once recorded.
 * Simulated calls on an in-memory database, with a fabricated added attraction (Water Slides).
 */
const h = vi.hoisted(() => ({ prompts: {} as Record<string, unknown>, cat: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.prompts }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { ATTRACTION_DEFAULT, attractionMenuGate, attractionMenuWords } from "@/lib/attraction-lines";

const SID = "CAmn04";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550404" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const set = async (key: string, value: unknown) => {
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.appSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });
  clearSettingsCache();
};
const names = () => ({ [`c${h.cat}`]: "water slides" });
const list = () => ["3", "1", `c${h.cat}`];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const [c] = await db.insert(schema.categories).values({ name: "Water Slides", ivrDigit: null, sortOrder: 4, active: true }).returning();
  await db.insert(schema.products).values({ categoryId: c.id, name: "Big Splash", priceCents: 9000, quantity: 1, active: true });
  h.cat = c.id;
  await call("incoming");
});
beforeEach(() => {
  h.prompts = {};
});

describe("MN-04 the gate (pure)", () => {
  const st = (mode: string, types = list().join("\n")) => ({ attractionMenuWordsMode: mode, phoneAttractionTypes: types });
  it("starts as today and the Owner can pick any of the four answers", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).attractionMenuWordsMode).toBe("as_today");
    const d = configDefs().find((x) => x.key === "attractionMenuWordsMode")!;
    expect(d.mode).toBe("edit");
    expect(d.choices).toEqual(["as_today", "none", "draft_voice", "approved_only"]);
  });
  it("today's list: every answer gives today's 1, 2, 3 and no draft words", () => {
    for (const mode of ["as_today", "none", "draft_voice", "approved_only"]) {
      const g = attractionMenuGate(st(mode, ""), "l", undefined, "For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3.", {});
      expect(Object.values(g.keys)).toEqual(ATTRACTION_DEFAULT);
      expect(g.draftWords).toBeNull();
    }
  });
  it("approved words in the computer voice: as_today follows the list; approved_only and none do not", () => {
    const words = attractionMenuWords(list(), "l", names());
    expect(attractionMenuGate(st("as_today"), "l", { recordingId: null }, words, names()).keys["3"]).toBe(`c${h.cat}`);
    expect(attractionMenuGate(st("approved_only"), "l", { recordingId: null }, words, names()).keys["3"]).toBe("3");
    expect(attractionMenuGate(st("none"), "l", { recordingId: null }, words, names()).keys["3"]).toBe("3");
  });
  it("approved_only follows the list once a recording with those words is on the line", () => {
    const words = attractionMenuWords(list(), "l", names());
    expect(attractionMenuGate(st("approved_only"), "l", { recordingId: 5, recordedWords: words }, "x", names()).keys["3"]).toBe(`c${h.cat}`);
    expect(attractionMenuGate(st("approved_only"), "l", { recordingId: 5, recordedWords: null }, words, names()).keys["3"]).toBe("3");
  });
  it("none never offers an added attraction, even when the words say it", () => {
    const words = attractionMenuWords(list(), "l", names());
    const g = attractionMenuGate(st("none"), "l", { recordingId: 5, recordedWords: words }, words, names());
    expect(Object.values(g.keys)).not.toContain(`c${h.cat}`);
  });
  it("none with only built-in attractions reordered follows today's rule for them", () => {
    const words = attractionMenuWords(["3", "1"], "l", {});
    const g = attractionMenuGate(st("none", "3\n1"), "l", undefined, words, {});
    expect(g.keys).toEqual({ "1": "3", "2": "1" });
  });
  it("draft_voice: suggested words and the list's keys until the line has a recording", () => {
    const g = attractionMenuGate(st("draft_voice"), "i", undefined, "today's words", names());
    expect(g.draftWords).toBe("For paddle boats, press 1. For jumping balloon instructions, press 2. For water slides, press 3.");
    expect(g.keys["3"]).toBe(`c${h.cat}`);
    const rec = attractionMenuGate(st("draft_voice"), "i", { recordingId: 9, recordedWords: "old words" }, "x", names());
    expect(rec.draftWords).toBeNull();
    expect(Object.values(rec.keys)).toEqual(ATTRACTION_DEFAULT);
  });
  it("draft_voice with only built-in attractions reordered (no added list): no draft words", () => {
    expect(attractionMenuGate(st("draft_voice", "3\n1"), "l", undefined, "x", {}).draftWords).toBeNull();
  });
});

describe("MN-04 on the phone line", () => {
  it("default: keys 2 and 6 menus and choices exactly as today", async () => {
    await set("phoneAttractionTypes", list().join("\n"));
    const before = await call("learn");
    expect(said(before)).toContain("For jumping balloons, press 1");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe("attraction?m=l&t=3");
    await set("attractionMenuWordsMode", "as_today");
    expect(await call("learn")).toBe(before);
  });
  it("draft_voice: the menu reads the suggested words and key 3 reaches the added attraction", async () => {
    await set("attractionMenuWordsMode", "draft_voice");
    const xml = await call("learn");
    expect(said(xml)).toContain("For paddle boats, press 1. For jumping balloons, press 2. For water slides, press 3.");
    expect(said(xml)).not.toContain("For laser tag, press 2");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe(`attraction?m=l&t=c${h.cat}`);
    expect(said(await call("instructions"))).toContain("For water slides, press 3.");
  });
  it("approved_only and none: today's three keys with approved words alone", async () => {
    h.prompts = { attraction_choice: { text: attractionMenuWords(list(), "l", names()) } };
    for (const mode of ["approved_only", "none"]) {
      await set("attractionMenuWordsMode", mode);
      expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe("attraction?m=l&t=3");
    }
    await set("attractionMenuWordsMode", "as_today");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe(`attraction?m=l&t=c${h.cat}`);
  });
});
