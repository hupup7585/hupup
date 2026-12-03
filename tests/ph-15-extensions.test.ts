import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham's main menu, key by key, with the office open and closed. Runs through handleVoice on an in-memory
 * database; nothing is dialed for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmm", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAmm", ...body }, callSid: "CAmm", from: "+18455550199" });
const press = (d: string) => call("menu-choice", { Digits: d });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const MISSED = "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!";


import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
const check = (v: string) => { const r = validateConfig(configDef("extMainKey")!, v); return r.ok ? null : r.error; };

/* PH-15 (Dec 2, 2026): how callers reach the extensions added in Admin. Default "none" (today: on no menu). */
const TEXT: Record<string, string> = { ext_main_key: "If you know your party's extension, press pound.", ext_enter_number: "Please enter the extension number, then press pound.", ext_submenu_entry: "For {name}, press {key}." };
const approve = (...keys: string[]) => ((globalThis as { __ov?: object }).__ov = Object.fromEntries(keys.map((k) => [k, { text: TEXT[k], approvedAt: new Date() }])));
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.open = true;
  (globalThis as { __ov?: object }).__ov = {};
  await saveSetting("operatorTargets", "Operator | (845) 555-0175 | 20");
  await set("ringExtraLines", "61 | Party Planning\n62 | Warehouse");
  await set("ringExtraRoutes", JSON.stringify({ "61": "6", "62": "5" }));
  await set("extReachedBy", "none");
  await set("extMainKey", "#");
});

describe("PH-15: added extensions", () => {
  it("default none: pound is not a choice and the menu says nothing new", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).extReachedBy).toBe("none");
    approve("ext_main_key", "ext_enter_number", "ext_submenu_entry");
    expect(redirect(await press("#"))).toBe("menu");
    expect(await call("menu")).not.toContain("press pound");
  });
  it("operator: the same as today (no menu key; a transfer to the extension still rings its line)", async () => {
    await set("extReachedBy", "operator");
    approve("ext_main_key", "ext_enter_number");
    expect(redirect(await press("#"))).toBe("menu");
    expect(redirect(await call("ext", {}, "n=61"))).toBe("ring?k=6");
    expect(redirect(await call("ext", {}, "n=99"))).toBe("voicemail?x=9");
  });
  it("key: waits for its lines; once approved, pound then the number rings that extension's line", async () => {
    await set("extReachedBy", "key");
    expect(redirect(await press("#"))).toBe("menu");
    approve("ext_main_key", "ext_enter_number");
    expect(await call("menu")).toContain("If you know your party's extension, press pound.");
    expect(redirect(await press("#"))).toBe("ext-pick");
    const pick = await call("ext-pick");
    expect(pick).toContain("Please enter the extension number, then press pound.");
    expect(pick).toContain('finishOnKey="#"');
    expect(redirect(await call("ext-pick-choice", { Digits: "62#" }))).toBe("ext?n=62");
    expect(redirect(await call("ext", {}, "n=62"))).toBe("ring?k=5");
    expect(redirect(await call("ext-pick-choice", { Digits: "77" }))).toBe("ext-pick?r=1");
    expect(redirect(await call("ext-pick-choice", { Digits: "77" }, "r=1"))).toBe("menu");
    expect(redirect(await call("ext-pick-choice", { Digits: "*" }))).toBe("menu");
  });
  it("submenu: one key for each added extension", async () => {
    await set("extReachedBy", "submenu");
    approve("ext_main_key", "ext_submenu_entry");
    expect(redirect(await press("#"))).toBe("ext-pick");
    const pick = await call("ext-pick");
    expect(pick).toContain("For Party Planning, press 1.");
    expect(pick).toContain("For Warehouse, press 2.");
    expect(redirect(await call("ext-pick-choice", { Digits: "1" }))).toBe("ext?n=61");
    expect(redirect(await call("ext-pick-choice", { Digits: "3" }))).toBe("ext-pick?r=1");
  });
  it("no added extension: pound stays not a choice", async () => {
    await set("extReachedBy", "key");
    await set("ringExtraLines", "");
    approve("ext_main_key", "ext_enter_number");
    expect(redirect(await press("#"))).toBe("menu");
  });
  it("refuses a main menu key already used; pound is accepted", () => {
    for (const k of ["0", "1", "8", "9", "*"]) expect(check(k)).toMatch(/already used/);
    expect(check("#")).toBeNull();
  });
  it("closed hours, Shabbos and Yom Tov apply: the extension goes through the line's ringing rules", async () => {
    h.open = false;
    // Main, Dec 3, 2026: key 6's after-hours ringing is on in this database, and its window covers the daytime, so this
    // test failed from about 8 AM New York time (the line correctly rang). Closed with no after-hours ringing = voicemail.
    // Phone Line audit, same day: also pinned to 3 AM New York on a weekday, so the real clock can never change it.
    await set("ringAfterHours6", false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T08:00:00Z"));
    try {
      expect(redirect(await call("ext", {}, "n=61"))).toBe("ring?k=6");
      expect(redirect(await call("ring", {}, "k=6"))).toMatch(/^voicemail\?x=6/);
    } finally {
      vi.useRealTimers();
    }
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("if (n) return back(vr, \"ext\", { n });");
    expect(flow).toContain("const locked = bookingLock(at, settings).locked;");
  });
});
