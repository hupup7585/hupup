import { describe, expect, it } from "vitest";
import twilio from "twilio";
import { PROMPTS, type PromptKey } from "@/lib/ivr/prompts";
import { _setDraftTtsForTests, _speakForTests } from "@/lib/ivr/flow";
import { ttsCounts, ttsFallbackList } from "@/lib/tts-fallback";
import { configDef } from "@/lib/config-registry";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* TTS fallback (Abraham, Wednesday, December 2, 2026, 11:54 PM ET): approved lines with no recording play in the live
   voice now; an upload replaces it; drafts stay off unless "Play Draft Wording by TTS" (off) is on. */
const keys = Object.keys(PROMPTS) as PromptKey[];
const draft = keys.find((k) => (PROMPTS[k] as { pending?: boolean }).pending && !(PROMPTS[k] as { vars?: string[] }).vars?.length)!;
const approved = keys.find((k) => !(PROMPTS[k] as { pending?: boolean }).pending && !(PROMPTS[k] as { vars?: string[] }).vars?.length && !/Bye for now!/.test(PROMPTS[k].text))!;
const speak = (prompts: object, key: PromptKey) => {
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, prompts as never, key);
  return vr.toString();
};

describe("TTS fallback", () => {
  it("an approved line with no recording plays in the live voice", () => {
    expect(speak({}, approved)).toMatch(/<Say/);
  });
  it("an uploaded recording plays instead, with no other change", () => {
    const xml = speak({ [approved]: { recordingId: 4242 } }, approved);
    expect(xml).toMatch(/<Play>[^<]*4242/);
    expect(xml).not.toMatch(/<Say/);
  });
  it("draft wording stays silent by default", () => {
    expect(speak({}, draft)).not.toMatch(/<Say|<Play/);
  });
  it("draft wording plays once Abraham approves it", () => {
    expect(speak({ [draft]: { approvedAt: new Date().toISOString() } }, draft)).toMatch(/<Say|<Play/);
  });
  it("with Play Draft Wording by TTS on, a draft plays in the live voice", () => {
    const p = {};
    _setDraftTtsForTests(p as never, true);
    expect(speak(p, draft)).toMatch(/<Say/);
  });
  it("the Admin list sorts every recordable slot into TTS, recorded, draft or retired", () => {
    const rows = ttsFallbackList({ [approved]: { recordingId: 1 } } as never, new Set());
    expect(rows.find((r) => r.key === approved)?.state).toBe("recorded");
    expect(rows.find((r) => r.key === draft)?.state).toBe("draft");
    const c = ttsCounts(rows);
    expect(c.tts + c.recorded + c.draft + c.retired).toBe(rows.length);
    expect(c.recorded).toBe(1);
    expect(rows.every((r) => !(PROMPTS[r.key as PromptKey] as { vars?: string[] }).vars?.length)).toBe(true);
    expect(ttsFallbackList({} as never, new Set([approved])).find((r) => r.key === approved)?.state).toBe("retired");
  });
  it("the switch is in Admin, off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).ttsDraftWording).toBe(false);
    expect(configDef("ttsDraftWording")?.label).toBe("Play Draft Wording by TTS");
  });
  it("prints the counts from the code (no uploads)", () => {
    const c = ttsCounts(ttsFallbackList({} as never));
    console.log(`TTS-COUNTS tts=${c.tts} recorded=${c.recorded} draft=${c.draft}`);
  });
});
