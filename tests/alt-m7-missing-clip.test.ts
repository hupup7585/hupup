import { beforeAll, describe, expect, it, vi } from "vitest";

/* M7 alternative (Owner options, Dec 3, 2026). Decision kept: number, letter and street clips are recorded. Today a
   missing clip already falls back: that one word is said by the computer voice. The Owner may choose instead to skip
   the missing word, or to say the whole line in the computer voice. Default = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import twilio from "twilio";
import { db, schema } from "@/lib/db";
import { MISSING_CLIP_MODES, _setMissingClipForTests, loadPromptOverrides, missingClipModeOf, textPieces, type MissingClipMode, type PromptKey } from "@/lib/ivr/prompts";
import { _speakForTests } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { choiceInfo } from "@/lib/choice-info";

const add = async (k: string) => {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: k, source: "upload", fileName: `${k}.mp3`, contentType: "audio/mpeg", sizeBytes: 1, complete: true }).returning();
  await db.insert(schema.voicePrompts).values({ key: k, recordingId: r.id }).onConflictDoNothing();
};
const speak = async (mode: MissingClipMode | null, key: PromptKey, vars?: Record<string, string>) => {
  const prompts = await loadPromptOverrides();
  if (mode) _setMissingClipForTests(prompts, mode);
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, prompts, key, vars);
  return [...vr.toString().matchAll(/<(Play|Say)[^>]*>([^<]*)<\/\1>/g)].map((m) => (m[1] === "Say" ? `say:${m[2]}` : "play"));
};
const PRICE = { town: "Highland Mills New York", price: "25 dollars" };

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  // every piece recorded except the word "dollars"
  for (const k of ["addr_price#1", "addr_price#2", "town:highland_mills_new_york", "word:twenty five"]) await add(k);
});

describe("M7: a missing number, letter or street clip", () => {
  it("starts as today (computer voice for the missing word), with three choices shown in Admin", () => {
    expect(SETTING_DEFAULTS.missingClipMode).toBe("computer_word");
    expect(configDef("missingClipMode")!.choices).toEqual([...MISSING_CLIP_MODES]);
    expect(choiceInfo("missingClipMode", "computer_word").label).toBe("Computer Voice for the Missing Word");
    expect(missingClipModeOf(undefined)).toBe("computer_word");
    expect(missingClipModeOf({ v: "skip_word" })).toBe("skip_word");
  });

  it("today (no setting saved): the recorded words play and only the missing word is said", async () => {
    const today = await speak(null, "addr_price", PRICE);
    expect(today).toEqual(["play", "play", "play", "play", "say:dollars"]);
    expect(await speak("computer_word", "addr_price", PRICE)).toEqual(today);
  });

  it("skip_word: the missing word is left out", async () => {
    expect(await speak("skip_word", "addr_price", PRICE)).toEqual(["play", "play", "play", "play"]);
  });

  it("whole_line: the whole line in the computer voice (no recordings)", async () => {
    const out = await speak("whole_line", "addr_price", PRICE);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => p.startsWith("say:"))).toBe(true);
    expect(out.join(" ")).toContain("25 dollars");
  });

  it("the same three answers for text read word by word (key 7 hours and the like)", async () => {
    const p = await loadPromptOverrides();
    expect(textPieces(p, "25 dollars")).toEqual([{ url: expect.any(String) }, { say: "dollars" }]);
    _setMissingClipForTests(p, "skip_word");
    expect(textPieces(p, "25 dollars")).toEqual([{ url: expect.any(String) }]);
    _setMissingClipForTests(p, "whole_line");
    expect(textPieces(p, "25 dollars")).toBeNull();
  });

  it("the saved setting reaches the phone line", async () => {
    await saveSetting("missingClipMode", "skip_word", null);
    clearSettingsCache();
    expect(await speak(null, "addr_price", PRICE)).toEqual(["play", "play", "play", "play"]);
    await saveSetting("missingClipMode", "computer_word", null);
    clearSettingsCache();
    expect(await speak(null, "addr_price", PRICE)).toEqual(["play", "play", "play", "play", "say:dollars"]);
  });
});
