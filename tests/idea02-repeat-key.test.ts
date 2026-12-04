import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #2, repeat the last line (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): one key plays the screen
 * again, only where the screen does not use that key, never on the main menu or payment steps, at most N times in a
 * row. Off by default. Simulated calls through handleVoice.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({ repeat_hint: { text: null, audioUrl: null, approvedAt: new Date() } }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addRepeat, repeatFree, repeatTarget } from "@/lib/ivr/repeat-key";
import { SCREENS } from "@/lib/ivr/screens";

const SID = "CAidea02";
const BASE = "https://hupup.example";
const call = (action: string, query = new URLSearchParams(), digits?: string) =>
  handleVoice({ action, query, body: { CallSid: SID, ...(digits !== undefined ? { Digits: digits } : {}) }, callSid: SID, from: "+18455550202" });
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
const actions = (xml: string) => [...xml.matchAll(/<Gather [^>]*action="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = BASE;
  await call("incoming");
});

describe("idea #2: repeat key", () => {
  it("is off: no key, 3 in a row, no hint; the hint line is a draft", () => {
    expect(SETTING_DEFAULTS.phoneRepeatKey).toBe("off");
    expect(SETTING_DEFAULTS.phoneRepeatMax).toBe("3");
    expect(SETTING_DEFAULTS.phoneRepeatHint).toBe("off");
    expect((PROMPTS.repeat_hint as { pending?: boolean }).pending).toBe(true);
  });

  it("off: a screen's key wait carries no repeat address (today)", async () => {
    await set("phoneRepeatKey", "off");
    const xml = await call("cats");
    expect(actions(xml).length).toBeGreaterThan(0);
    for (const a of actions(xml)) expect(a).not.toContain("rp=");
  });

  it("free key only: a screen that uses the key never repeats on it", () => {
    expect(SCREENS.cats.keys).not.toContain("9");
    expect(repeatFree("cats-choice", new URLSearchParams(), "9")).toBe(true);
    expect(repeatFree("cats-choice", new URLSearchParams(), "1")).toBe(false);
    expect(repeatFree("menu-choice", new URLSearchParams(), "9")).toBe(false); // the main menu has star
  });

  it("on (key 9): the screen's wait carries its address; key 9 plays the screen again", async () => {
    await set("phoneRepeatKey", "9");
    const xml = await call("cats");
    const a = actions(xml).find((x) => x.includes("rp="));
    expect(a).toBeTruthy();
    const u = new URL(a!);
    expect(u.searchParams.get("rp")!.startsWith(`${BASE}/api/voice/cats`)).toBe(true);
    const again = await call(u.pathname.split("/").pop()!, u.searchParams, "9");
    expect(again).toMatch(/<Redirect method="POST">[^<]*\/api\/voice\/cats\?rn=1<\/Redirect>/);
  });

  it("another key goes on as today (the repeat address is taken off first)", async () => {
    const xml = await call("cats");
    const u = new URL(actions(xml).find((x) => x.includes("rp="))!);
    const next = await call(u.pathname.split("/").pop()!, u.searchParams, "0");
    expect(next).not.toMatch(/rn=1/);
  });

  it("at most phoneRepeatMax times in a row", () => {
    const q = (n: number) => new URLSearchParams({ rp: `${BASE}/api/voice/cats`, rn: String(n) });
    const s = { phoneRepeatKey: "9", phoneRepeatMax: "2" };
    expect(repeatTarget({ action: "cats-choice", query: q(1), digits: "9" }, s, BASE)?.count).toBe(2);
    expect(repeatTarget({ action: "cats-choice", query: q(2), digits: "9" }, s, BASE)).toBeNull();
  });

  it("never replays an address that is not one of our own steps", () => {
    const q = new URLSearchParams({ rp: "https://evil.example/api/voice/cats", rn: "0" });
    expect(repeatTarget({ action: "cats-choice", query: q, digits: "9" }, { phoneRepeatKey: "9" }, BASE)).toBeNull();
  });

  it("never on the main menu or a payment step", () => {
    const xml = '<Response><Gather numDigits="1" action="https://hupup.example/api/voice/menu-choice"></Gather></Response>';
    expect(addRepeat(xml, { base: BASE, action: "menu", query: new URLSearchParams(), key: "9", count: 0, noRepeat: false })).toBe(xml);
    expect(addRepeat(xml.replace("menu-choice", "cats-choice"), { base: BASE, action: "cats", query: new URLSearchParams(), key: "9", count: 0, noRepeat: true })).toBe(xml.replace("menu-choice", "cats-choice"));
  });

  it("pound: a one-key wait that finished on pound now lets pound through as a key", () => {
    const xml = '<Response><Gather numDigits="1" finishOnKey="#" action="https://hupup.example/api/voice/cats-choice"></Gather></Response>';
    const out = addRepeat(xml, { base: BASE, action: "cats", query: new URLSearchParams(), key: "#", count: 0, noRepeat: false });
    expect(out).toContain('finishOnKey=""');
    expect(out).toContain("rp=");
  });

  it("hint: the main menu says it only with After the Main Menu and an approved line", async () => {
    await set("phoneRepeatHint", "off");
    expect(await call("menu")).not.toContain("to hear it again");
    await set("phoneRepeatHint", "menu");
    expect(await call("menu")).toContain("On any other menu, to hear it again, press 9.");
    await set("phoneRepeatHint", "off");
    await set("phoneRepeatKey", "off");
  });
});
