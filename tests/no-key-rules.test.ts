import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A items 1 to 3 (Abraham, Dec 2, 2026, 1:34 AM ET): the main menu's no-key ending, every other screen's no-key
 * line and ending (a default and a screen's own values), and the wrong-key limit, all editable in Admin. With nothing
 * changed in Admin the phone does exactly what it did (R5). Simulated calls, in-memory database.
 */
const h = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { noKeyRules, parseScreenTiming } from "@/lib/ivr/no-key";
import { configDef } from "@/lib/config-registry";
import { ensureSession } from "@/lib/ivr/session";

let sid = "CAnokey0";
let n = 0;
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550177" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const text = (xml: string) => xml.replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const P = (k: keyof typeof PROMPTS) => PROMPTS[k].text;
/** no_input_final plays in two pieces (with the shared "Bye for now!"): its opening words */
const BYE = "It sounds like we got disconnected";
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");
const KEYS = ["phoneMenuNoKeyEnd", "phoneMenuNoKeyEndLine", "phoneNoKeyLine", "phoneNoKeyEnd", "phoneNoKeyEndLine", "phoneNoKeyVoicemailBox", "phoneScreenTiming", "phoneWrongKeyLine", "phoneWrongKeyLimit", "phoneWrongKeyEnd", "phoneWrongKeyEndLine"];

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(async () => {
  for (const k of KEYS) await set(k, String((SETTING_DEFAULTS as unknown as Record<string, unknown>)[k]));
  sid = `CAnokey${++n}`;
  await ensureSession(sid, "+18455550177");
});

describe("defaults = today (R5)", () => {
  it("the defaults are today's lines and endings", () => {
    const r = noKeyRules(SETTING_DEFAULTS as never, (k) => k in PROMPTS);
    expect(r).toMatchObject({ menuEnding: "hangup", menuEndLine: "no_input_final", noKeyLine: "no_choice", ending: "hangup", endLine: "no_input_final", wrongLine: "not_valid", wrongLimit: 0, wrongEndLine: null, screens: {} });
  });
  it("main menu: no_input_final and hang up; another screen: no_choice and the screen again, then no_input_final and hang up; a wrong key: not_valid and the same screen, every time", async () => {
    const t0 = Date.now() - 21_000;
    const end = text(await call("no-key", {}, { to: "menu", np: "3", t0: String(t0) }));
    expect(end).toContain(BYE);
    expect(end).toContain("<Hangup/>");
    const again = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 10_000) }));
    expect(again).toContain(P("no_choice"));
    expect(redirect(again)).toMatch(/^instructions/);
    const last = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 61_000) }));
    expect(last).toContain(BYE);
    expect(last).toContain("<Hangup/>");
    for (let i = 0; i < 12; i++) {
      const w = text(await call("menu-choice", { Digits: "#" }));
      expect(w).toContain(P("not_valid"));
      expect(redirect(w)).toBe("menu");
    }
  });
});

describe("item 1: the main menu's ending", () => {
  it("operator: the chosen line, then key 0's ring list", async () => {
    await set("phoneMenuNoKeyEnd", "operator");
    const end = text(await call("no-key", {}, { to: "menu", np: "3", t0: String(Date.now() - 21_000) }));
    expect(end).toContain(BYE);
    expect(redirect(end)).toBe("ring?k=0");
    expect(end).not.toContain("<Hangup/>");
  });
  it("voicemail, another line first, or none", async () => {
    await set("phoneMenuNoKeyEnd", "voicemail");
    await set("phoneMenuNoKeyEndLine", "no_choice");
    let end = text(await call("no-key", {}, { to: "menu", np: "3", t0: String(Date.now() - 21_000) }));
    expect(end).toContain(P("no_choice"));
    expect(end).not.toContain(BYE);
    expect(redirect(end)).toBe("voicemail");
    await set("phoneMenuNoKeyEndLine", "none");
    await set("phoneNoKeyVoicemailBox", "4");
    end = text(await call("no-key", {}, { to: "menu", np: "3", t0: String(Date.now() - 21_000) }));
    expect(end).not.toContain(P("no_choice"));
    expect(redirect(end)).toBe("voicemail?x=4");
  });
  it("the plays and seconds still come from the phone timers (not yet: the menu again)", async () => {
    await set("phoneMenuNoKeyEnd", "operator");
    expect(redirect(await call("no-key", {}, { to: "menu", np: "2", t0: String(Date.now() - 60_000) }))).toContain("menu?np=2");
  });
});

describe("item 2: no key on every other screen", () => {
  it("the default line and ending from Admin (menu, voicemail, operator)", async () => {
    await set("phoneNoKeyLine", "none");
    const quiet = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 10_000) }));
    expect(quiet).not.toContain(P("no_choice"));
    expect(redirect(quiet)).toMatch(/^instructions/);
    await set("phoneNoKeyEnd", "menu");
    expect(redirect(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 61_000) }))).toBe("menu");
    await set("phoneNoKeyEnd", "voicemail");
    expect(redirect(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 61_000) }))).toBe("voicemail");
    await set("phoneNoKeyEnd", "operator");
    await set("phoneNoKeyEndLine", "none");
    const op = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 61_000) }));
    expect(op).not.toContain(BYE);
    expect(redirect(op)).toBe("ring?k=0");
  });
  it("a screen's own values win: its wait (the Gather timeout), its end seconds, its line and its ending; other screens keep the defaults", async () => {
    await set("phoneScreenTiming", "instructions: wait=9, end=30, line=not_valid, ending=menu, endline=none");
    expect(await call("instructions")).toMatch(/<Gather [^>]*timeout="9"/);
    expect(await call("learn")).toMatch(/<Gather [^>]*timeout="5"/);
    const again = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 10_000) }));
    expect(again).toContain(P("not_valid"));
    const end = text(await call("idle", {}, { to: "instructions", nk: String(Date.now() - 31_000) }));
    expect(end).not.toContain(BYE);
    expect(redirect(end)).toBe("menu");
    // learn: the default 60 seconds and hang-up
    expect(redirect(await call("idle", {}, { to: "learn", nk: String(Date.now() - 31_000) }))).toMatch(/^learn/);
  });
  it("the per-screen list is checked in Admin, in words", () => {
    const known = (k: string) => k in PROMPTS;
    expect(parseScreenTiming("cart: wait=8, end=120, ending=menu", known)).toEqual({ screens: { cart: { wait: 8, end: 120, ending: "menu" } }, problem: null });
    expect(parseScreenTiming("cart wait=8", known).problem).toMatch(/start with the screen name/);
    expect(parseScreenTiming("cart: wait=1", known).problem).toMatch(/2 to 30/);
    expect(parseScreenTiming("cart: end=5", known).problem).toMatch(/20 to 600/);
    expect(parseScreenTiming("cart: ending=fax", known).problem).toMatch(/hangup, operator, voicemail, menu/);
    expect(parseScreenTiming("cart: line=nope", known).problem).toMatch(/not a recording slot/);
    expect(parseScreenTiming("cart: wait=8\ncart: end=60", known).problem).toMatch(/twice/);
    expect(parseScreenTiming("", known)).toEqual({ screens: {}, problem: null });
  });
});

describe("item 3: wrong keys", () => {
  it("another line, or none", async () => {
    await set("phoneWrongKeyLine", "no_choice");
    expect(text(await call("menu-choice", { Digits: "#" }))).toContain(P("no_choice"));
    await set("phoneWrongKeyLine", "none");
    const w = text(await call("menu-choice", { Digits: "#" }));
    expect(w).not.toContain(P("not_valid"));
    expect(redirect(w)).toBe("menu");
  });
  it("a limit of 3: the third wrong key in a row ends with the chosen ending; a right key starts the count again", async () => {
    await set("phoneWrongKeyLimit", "3");
    await set("phoneWrongKeyEnd", "voicemail");
    await set("phoneWrongKeyEndLine", "no_input_final");
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("menu");
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("menu");
    await call("menu-choice", { Digits: "6" }); // a right key (learn)
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("menu");
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("menu");
    const third = text(await call("menu-choice", { Digits: "#" }));
    expect(third).toContain(P("not_valid"));
    expect(third).toContain(BYE);
    expect(redirect(third)).toBe("voicemail");
    // the count starts again after the ending
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("menu");
  });
  it("hang up and operator endings", async () => {
    await set("phoneWrongKeyLimit", "1");
    await set("phoneWrongKeyEnd", "hangup");
    expect(await call("menu-choice", { Digits: "#" })).toContain("<Hangup/>");
    await set("phoneWrongKeyEnd", "operator");
    expect(redirect(await call("menu-choice", { Digits: "#" }))).toBe("ring?k=0");
  });
});

describe("Admin (R2): every setting is editable with its default and a plain sentence", () => {
  it("each is on All settings, group Phone: timing, with an explanation; bad values are refused in words", () => {
    for (const k of KEYS) {
      const d = configDef(k)!;
      expect(d?.mode, k).toBe("edit");
      expect(d.group).toBe("Phone: timing");
      expect(d.explain?.what.length, k).toBeGreaterThan(20);
    }
    const rule = (k: string) => configDef(k)!.rule!;
    expect(rule("phoneNoKeyLine")("no_choice")).toBeNull();
    expect(rule("phoneNoKeyLine")("none")).toBeNull();
    expect(rule("phoneNoKeyLine")("nope")).toMatch(/recording slot/);
    expect(rule("phoneScreenTiming")("cart: wait=99")).toMatch(/2 to 30/);
    expect(rule("phoneWrongKeyLimit")("11")).toMatch(/0 to 10/);
  });
});
