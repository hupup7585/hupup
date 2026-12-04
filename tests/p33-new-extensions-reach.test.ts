import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham's main menu, key by key, with the office open and closed. Runs through handleVoice on an in-memory
 * database; nothing is dialed for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp33", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  open: true,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}), // merges data like the real session
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false })); // ringing rules: weekday (Phone Menu v3)
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open })); // each line's hours follow the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAp33", ...body }, callSid: "CAp33", from: "+18455550199" });
const press = (d: string) => call("menu-choice", { Digits: d });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const MISSED = "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!";


import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { PROMPTS } from "@/lib/ivr/prompts";
import { refuseNewExtReach, NEW_EXT_BLOCKED_NOTE } from "@/lib/ivr/new-ext-reach";
import { CHOICE_INFO } from "@/lib/choice-info";

/*
 * P33 (Abraham through Hark, Dec 3, 2026, 11:25 PM ET): "How callers reach new extensions". Operator Only is the
 * default (today). Options 2 and 3 need main-menu words that are EMPTY and waiting; these tests use placeholder words
 * that exist only inside this test file (never in the app, never on live).
 */
const TEST_WORDS: Record<string, string> = { ext33_menu_key: "TEST placeholder key words.", ext33_enter_number: "TEST placeholder number words.", ext33_typed: "TEST placeholder typed words." };
const approve = (...keys: string[]) => ((globalThis as { __ov?: object }).__ov = Object.fromEntries(keys.map((k) => [k, { text: TEST_WORDS[k], approvedAt: new Date() }])));
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const norm = (xml: string) => xml.replace(/t0=\d+/g, "t0=T");
const gatherOf = (xml: string) => xml.match(/<Gather [^>]*>/)?.[0] ?? "";
void db; void schema; void MISSED;

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.open = true;
  (globalThis as { __ov?: object }).__ov = {};
  await set("ringExtraLines", "61 | Party Planning\n62 | Warehouse");
  await set("ringExtraRoutes", JSON.stringify({ "61": "6", "62": "5" }));
  await set("extReachedBy", "none");
  await set("extMainKey", "#");
  await set("newExtReach", "operator");
});

describe("P33: how callers reach new extensions", () => {
  it("the words for options 2 and 3 are empty and waiting; nothing is written or recorded", () => {
    for (const k of ["ext33_menu_key", "ext33_enter_number", "ext33_typed"] as const) expect(PROMPTS[k]).toMatchObject({ text: "", pending: true });
  });

  it("default Operator Only: today's main menu, unchanged, key for key", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).newExtReach).toBe("operator");
    const today = await call("menu");
    expect(gatherOf(today)).toContain('numDigits="1"');
    expect(gatherOf(today)).toContain('finishOnKey=""');
    expect(today).not.toContain("TEST placeholder");
    expect(redirect(await press("#"))).toBe("menu");
    expect(redirect(await press("61"))).toBe("menu"); // never more than one key today
  });

  it("Admin blocks options 2 and 3 with the note until the words are filled and approved", async () => {
    expect(await refuseNewExtReach("newExtReach", "operator")).toBeNull();
    expect(await refuseNewExtReach("newExtReach", "menu_key")).toContain(NEW_EXT_BLOCKED_NOTE);
    expect(await refuseNewExtReach("newExtReach", "typed")).toContain(NEW_EXT_BLOCKED_NOTE);
    const { saveDraft, publishDraft } = await import("@/lib/config-versions");
    const draft = await saveDraft("newExtReach", "typed", null, "test"); // a draft may be saved; publishing it is refused
    await expect(publishDraft("newExtReach", draft.id, null)).rejects.toThrow(NEW_EXT_BLOCKED_NOTE);
    expect(CHOICE_INFO.newExtReach.menu_key.note).toContain("needs approved main-menu words");
    expect(CHOICE_INFO.newExtReach.typed.note).toContain("needs approved main-menu words");
  });

  it("chosen but words empty or not approved: the main menu stays exactly as today", async () => {
    const today = await call("menu");
    for (const mode of ["menu_key", "typed"]) {
      await set("newExtReach", mode);
      (globalThis as { __ov?: object }).__ov = { ext33_menu_key: { text: "TEST placeholder key words." }, ext33_typed: { text: "TEST placeholder typed words." } }; // words but not approved
      expect(norm(await call("menu"))).toBe(norm(today));
      expect(redirect(await press("#"))).toBe("menu");
    }
  });

  it("option 2 (preview test words): pound, then the number rings that extension; star and a second miss go to the main menu", async () => {
    await set("newExtReach", "menu_key");
    approve("ext33_menu_key", "ext33_enter_number");
    expect(await refuseNewExtReach("newExtReach", "menu_key")).toBeNull();
    expect(await call("menu")).toContain("TEST placeholder key words.");
    expect(redirect(await press("#"))).toBe("ext33-pick");
    const pick = await call("ext33-pick");
    expect(pick).toContain("TEST placeholder number words.");
    expect(gatherOf(pick)).toContain('finishOnKey="#"');
    expect(redirect(await call("ext33-choice", { Digits: "62#" }))).toBe("ext?n=62");
    expect(redirect(await call("ext", {}, "n=62"))).toBe("ring?k=5");
    expect(redirect(await call("ext33-choice", { Digits: "77" }))).toBe("ext33-pick?r=1");
    expect(redirect(await call("ext33-choice", { Digits: "" }, "r=1"))).toBe("menu");
    expect(redirect(await call("ext33-choice", { Digits: "*" }))).toBe("menu");
    expect(redirect(await press("3"))).toBe("ring?k=4"); // the other keys as today
  });

  it("option 3 (preview test words): the number typed at the main menu rings that extension; one key works as today", async () => {
    await set("newExtReach", "typed");
    approve("ext33_typed");
    const menu = await call("menu");
    expect(menu).toContain("TEST placeholder typed words.");
    expect(gatherOf(menu)).toContain('finishOnKey="#"');
    expect(gatherOf(menu)).not.toContain("numDigits");
    expect(redirect(await press("61#"))).toBe("ext?n=61");
    expect(redirect(await press("61"))).toBe("ext?n=61");
    // phone audit (Dec 4, 2026): a number that is not an extension is the first key pressed, as the main menu takes it
    expect(redirect(await press("99"))).toBe(redirect(await press("9")));
    expect(redirect(await press("11"))).toBe(redirect(await press("1")));
    expect(redirect(await press("3"))).toBe("ring?k=4");
    expect(redirect(await press("3#"))).toBe("ring?k=4");
  });

  it("phone audit (Dec 4, 2026): only an extension with a line to ring; a one-digit extension or none keeps Operator Only", async () => {
    const { newExtSetupProblem } = await import("@/lib/ivr/new-ext-reach");
    const base = { ringExtraLines: "61 | Party Planning\n62 | Warehouse", ringExtraRoutes: JSON.stringify({ "61": "6", "62": "5" }), extMainKey: "#" };
    expect(newExtSetupProblem(base, "typed")).toBeNull();
    expect(newExtSetupProblem({ ...base, ringExtraLines: "6 | Party Planning", ringExtraRoutes: JSON.stringify({ "6": "6" }) }, "typed")).toMatch(/one-digit/);
    expect(newExtSetupProblem({ ...base, ringExtraRoutes: "{}" }, "menu_key")).toMatch(/no added extension with a line/);
    expect(newExtSetupProblem({ ...base, extMainKey: "9" }, "menu_key")).toMatch(/pound/);
    // an extension listed with no line to ring is not reached (it used to fall into the comments box)
    await set("newExtReach", "typed");
    approve("ext33_typed");
    await set("ringExtraLines", "61 | Party Planning\n62 | Warehouse\n63 | Office");
    expect(redirect(await press("63"))).not.toBe("ext?n=63");
    await set("ringExtraLines", "61 | Party Planning\n62 | Warehouse");
  });

  it("star and no key work the same as today with every option", async () => {
    const star0 = await press("*");
    const none0 = await call("menu-choice", { Digits: "" });
    for (const [mode, keys] of [["menu_key", ["ext33_menu_key", "ext33_enter_number"]], ["typed", ["ext33_typed"]]] as const) {
      await set("newExtReach", mode);
      approve(...keys);
      expect(norm(await press("*"))).toBe(norm(star0));
      expect(norm(await call("menu-choice", { Digits: "" }))).toBe(norm(none0));
      // the menu's own wait and its 3 plays: same timeout and same no-key path
      expect(gatherOf(await call("menu")).match(/timeout="\d+"/)?.[0]).toBe(gatherOf(await (async () => { await set("newExtReach", "operator"); return call("menu"); })()).match(/timeout="\d+"/)?.[0]);
    }
  });
});
