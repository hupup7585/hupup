import { beforeAll, describe, expect, it, vi } from "vitest";

/* MN-08 (owner options, Dec 3, 2026): the voice of each part (voiceSwitchMode). puck_until_all (default, today);
 * achird_fixed_puck_live = recordings for fixed parts, the computer voice (Puck) for every changing part;
 * achird_everywhere = Achird for every part with no recording, only behind the paid Google voice switch (refused when
 * it is off; never turns it on). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import twilio from "twilio";
import { db, schema } from "@/lib/db";
import { loadPromptOverrides, type PromptKey } from "@/lib/ivr/prompts";
import { _setVoiceModeForTests, _speakForTests } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { saveDraft, publishDraft } from "@/lib/config-versions";
import { VOICE_MODES, effectiveVoiceMode, voiceForPart, voiceModeRefusal, type VoiceMode } from "@/lib/voice-mode";

const add = async (k: string) => {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: k, source: "upload", fileName: `${k}.mp3`, contentType: "audio/mpeg", sizeBytes: 1, complete: true }).returning();
  await db.insert(schema.voicePrompts).values({ key: k, recordingId: r.id }).onConflictDoNothing();
};
const setGoogle = async (on: boolean) => {
  await db.insert(schema.appSettings).values({ key: "googleLiveVoice", value: on as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: on as never } });
  clearSettingsCache();
};
/** What a line plays: each part as play (a recording), google (the paid Achird link) or say (the computer voice). */
const speak = async (mode: VoiceMode | null, key: PromptKey, vars?: Record<string, string>) => {
  const prompts = await loadPromptOverrides();
  if (mode) _setVoiceModeForTests(prompts, mode);
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, prompts, key, vars);
  const xml = vr.toString();
  return [...xml.matchAll(/<(Play|Say)[^>]*>([^<]*)<\/\1>/g)].map((m) => (m[1] === "Say" ? `say:${m[2]}` : m[2].includes("/api/voice-audio/live") ? "google" : "play"));
};
const PRICE = { town: "Highland Mills New York", price: "25 dollars" };

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  for (const k of ["addr_price#1", "addr_price#2", "town:highland_mills_new_york", "word:twenty five", "word:dollars"]) await add(k);
});

describe("MN-08 the choice", () => {
  it("starts as today with three answers", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).voiceSwitchMode).toBe("puck_until_all");
    expect(configDefs().find((x) => x.key === "voiceSwitchMode")!.choices).toEqual([...VOICE_MODES]);
    // the paid Google voice stays locked on purpose
    expect(configDefs().find((x) => x.key === "googleLiveVoice")!.mode).toBe("locked");
  });
  it("voice per part under each answer (Google voice off, as today)", () => {
    const table = (m: VoiceMode) => (["fixed_recorded", "fixed_unrecorded", "live_recorded", "live_unrecorded"] as const).map((p) => voiceForPart(p, m, false));
    expect(table("puck_until_all")).toEqual(["recording", "computer_voice", "recording", "computer_voice"]);
    expect(table("achird_fixed_puck_live")).toEqual(["recording", "computer_voice", "computer_voice", "computer_voice"]);
    expect(table("achird_everywhere")).toEqual(table("puck_until_all")); // never turns on the paid voice
    expect(effectiveVoiceMode("achird_everywhere", false)).toBe("puck_until_all");
  });
  it("voice per part with the paid Google voice already on", () => {
    const table = (m: VoiceMode) => (["fixed_recorded", "fixed_unrecorded", "live_recorded", "live_unrecorded"] as const).map((p) => voiceForPart(p, m, true));
    expect(table("puck_until_all")).toEqual(["recording", "computer_voice", "recording", "google_achird"]);
    expect(table("achird_fixed_puck_live")).toEqual(["recording", "computer_voice", "computer_voice", "computer_voice"]);
    expect(table("achird_everywhere")).toEqual(table("puck_until_all")); // P24: Achird is never used
  });
  it("Admin always refuses achird_everywhere (P24, Dec 3: Puck forever)", async () => {
    expect(voiceModeRefusal("achird_everywhere", false)).toMatch(/cannot be turned on/);
    expect(voiceModeRefusal("achird_everywhere", true)).toMatch(/not used \(Abraham, Dec 3\)/);
    expect(voiceModeRefusal("achird_fixed_puck_live", false)).toBeNull();
    const d = await saveDraft("voiceSwitchMode", "achird_everywhere", null, "test");
    await expect(publishDraft("voiceSwitchMode", d.id, null)).rejects.toThrow(/not used \(Abraham, Dec 3\)/);
    clearSettingsCache();
  });
  it("Hotline prompts, slots page shows Missing Clips: N", () => {
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/VoiceSwitches.tsx", "utf8")).toContain("Missing Clips: {p.missing}");
  });
});

describe("MN-08 on the phone line", () => {
  it("default (no answer set) and puck_until_all: a recorded line with changing parts plays every recording", async () => {
    const today = await speak(null, "addr_price", PRICE);
    expect(today).toEqual(["play", "play", "play", "play", "play"]);
    expect(await speak("puck_until_all", "addr_price", PRICE)).toEqual(today);
    expect(await speak("achird_everywhere", "addr_price", PRICE)).toEqual(today); // Google off: today
  });
  it("achird_fixed_puck_live: the fixed pieces play, the town and price are said by the computer voice", async () => {
    expect(await speak("achird_fixed_puck_live", "addr_price", PRICE)).toEqual(["play", "say:Highland Mills New York", "play", "say:25 dollars"]);
  });
  it("a fixed line with no recording: the computer voice in every answer while the Google voice is off", async () => {
    for (const m of [null, ...VOICE_MODES]) expect((await speak(m, "cart_cleared")).every((p) => p.startsWith("say:")), String(m)).toBe(true);
  });
  it("with the paid Google voice on (switched on elsewhere): achird_everywhere still plays as today (P24, Dec 3)", async () => {
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    await setGoogle(true);
    try {
      expect((await speak("achird_everywhere", "cart_cleared")).every((p) => p.startsWith("say:"))).toBe(true);
      expect((await speak("puck_until_all", "cart_cleared")).every((p) => p.startsWith("say:"))).toBe(true);
      expect(await speak("achird_fixed_puck_live", "addr_price", PRICE)).toEqual(["play", "say:Highland Mills New York", "play", "say:25 dollars"]);
    } finally {
      delete process.env.GOOGLE_TTS_API_KEY;
      await setGoogle(false);
    }
  });
});
