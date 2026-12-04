import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #1, speak instead of press (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): on a one-key menu the
 * caller may also say the key. Off by default (keys only, as Abraham decided). Simulated calls through handleVoice.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addSpeech, spokenKey } from "@/lib/ivr/speak-keys";

const SID = "CAidea01";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550111" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1];
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await call("incoming");
});

describe("idea #1: say the key", () => {
  it("is off (keys only)", () => {
    expect(SETTING_DEFAULTS.phoneSpeakKeys).toBe("off");
  });

  it("hears one key: words, digits, star, pound; anything else is no key", () => {
    expect(spokenKey("one")).toBe("1");
    expect(spokenKey("Press two.")).toBe("2");
    expect(spokenKey("number 3")).toBe("3");
    expect(spokenKey("zero")).toBe("0");
    expect(spokenKey("star")).toBe("*");
    expect(spokenKey("pound")).toBe("#");
    expect(spokenKey("I want customer service")).toBeNull();
    expect(spokenKey("one two")).toBeNull();
    expect(spokenKey("")).toBeNull();
  });

  it("main menu only: the main menu listens; other menus stay keys only", () => {
    const xml = '<Response><Gather input="dtmf" numDigits="1" action="https://x/api/voice/menu-choice?t0=1"></Gather><Gather input="dtmf" numDigits="1" action="https://x/api/voice/cats-choice"></Gather><Gather input="dtmf" numDigits="5" action="https://x/api/voice/zip-check-got"></Gather></Response>';
    const out = addSpeech(xml, "main_menu");
    expect(out).toContain('input="dtmf speech" numDigits="1" action="https://x/api/voice/menu-choice?sk=1&amp;t0=1"');
    expect(out).toContain('action="https://x/api/voice/cats-choice"></Gather>');
    const every = addSpeech(xml, "every_menu");
    expect(every).toContain("cats-choice?sk=1");
    expect(every).not.toContain("zip-check-got?sk=1"); // typed numbers stay keys only
  });

  it("simulated call, off: the main menu is keys only", async () => {
    await set("phoneSpeakKeys", "off");
    const xml = await call("menu");
    expect(xml).not.toContain("speech");
  });

  it("simulated call, main menu: listens; saying 'press one' does what key 1 does; other words are no key", async () => {
    await set("phoneSpeakKeys", "main_menu");
    const xml = await call("menu");
    expect(xml).toMatch(/<Gather input="dtmf speech"[^>]*menu-choice\?sk=1/);
    const byKey = redirect(await call("menu-choice", { Digits: "1" }, "t0=1"));
    const bySpeech = redirect(await call("menu-choice", { SpeechResult: "Press one." }, "sk=1&t0=1"));
    expect(bySpeech).toBe(byKey);
    const noKey = await call("menu-choice", {}, "t0=1");
    const words = await call("menu-choice", { SpeechResult: "hello there" }, "sk=1&t0=1");
    expect(redirect(words)).toBe(redirect(noKey));
    await set("phoneSpeakKeys", "off");
  });
});
