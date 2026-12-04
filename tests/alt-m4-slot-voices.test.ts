import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* M4 alternative (Owner options, Dec 3, 2026). Decision kept: Puck live voice; Achird only after everything is recorded.
   Alternative: a voice per slot (Default / Puck / Achird), one JSON setting, default Default for every slot = today.
   Achird per slot plays only when the paid Google voice is already on; Admin refuses to save it otherwise. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", () => ({ requireOwner: async () => ({ userId: 1, role: "owner" }) }));

import twilio from "twilio";
import { db, schema } from "@/lib/db";
import { loadPromptOverrides, type PromptKey } from "@/lib/ivr/prompts";
import { _setSlotVoicesForTests, _speakForTests } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, clearSettingsCache, getSettings } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { saveDraft, publishDraft } from "@/lib/config-versions";
import { SLOT_ACHIRD_REFUSAL, checkSlotVoices, parseSlotVoices, slotVoiceNow, slotVoicesRefusal } from "@/lib/slot-voices";
import { setSlotVoiceAction } from "@/app/admin/(app)/phone/prompts/slots/actions";

const setGoogle = async (on: boolean) => {
  await db.insert(schema.appSettings).values({ key: "googleLiveVoice", value: on as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: on as never } });
  clearSettingsCache();
};
const xml = async (raw: unknown | undefined, key: PromptKey, vars?: Record<string, string>) => {
  const prompts = await loadPromptOverrides();
  if (raw !== undefined) _setSlotVoicesForTests(prompts, raw);
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, prompts, key, vars);
  return vr.toString();
};

beforeAll(() => { process.env.PUBLIC_BASE_URL = "https://hupup.example"; });

describe("M4: voice per slot", () => {
  it("starts empty: Default for every slot (today), editable in Admin with a check", () => {
    expect(SETTING_DEFAULTS.slotVoices).toBe("");
    const d = configDef("slotVoices")!;
    expect(d.mode).toBe("edit");
    expect(d.rule!("")).toBeNull();
    expect(d.rule!('{"cart_cleared":"puck"}')).toBeNull();
    expect(d.rule!('{"not_a_slot":"puck"}')).toMatch(/not a recording slot/);
    expect(checkSlotVoices('{"cart_cleared":"loud"}')).toMatch(/default, puck or achird/);
    expect(parseSlotVoices('{"a":"default","b":"puck"}')).toEqual({ b: "puck" });
    expect(slotVoiceNow("achird", false)).toBeNull();
    expect(slotVoiceNow(undefined, true)).toBeNull();
  });

  it("today's phone line is unchanged with no entries (byte for byte)", async () => {
    for (const k of ["cart_cleared", "main_menu"] as PromptKey[]) {
      const today = await xml(undefined, k);
      expect(await xml("", k)).toBe(today);
      expect(await xml("{}", k)).toBe(today);
      expect(await xml('{"other_line":"puck"}', k)).toBe(today);
    }
  });

  it("Puck: the line is read by the computer voice in Puck", async () => {
    const out = await xml('{"cart_cleared":"puck"}', "cart_cleared");
    expect(out).toContain('voice="Google.en-US-Chirp3-HD-Puck"');
    expect(out).not.toContain("/api/voice-audio/live");
  });

  it("Achird plays as today, with the paid Google voice off or on (P24, Dec 3: Achird is never used)", async () => {
    const today = await xml(undefined, "cart_cleared");
    expect(await xml('{"cart_cleared":"achird"}', "cart_cleared")).toBe(today);
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    await setGoogle(true);
    try {
      expect(await xml('{"cart_cleared":"achird"}', "cart_cleared")).not.toContain("/api/voice-audio/live");
    } finally {
      delete process.env.GOOGLE_TTS_API_KEY;
      await setGoogle(false);
    }
  });

  it("Achird is always refused at save (P24, Dec 3), in All settings and the slot selector", async () => {
    expect(slotVoicesRefusal('{"cart_cleared":"achird"}', false)).toBe(SLOT_ACHIRD_REFUSAL);
    expect(slotVoicesRefusal('{"cart_cleared":"achird"}', true)).toBe(SLOT_ACHIRD_REFUSAL);
    const d = await saveDraft("slotVoices", '{"cart_cleared":"achird"}', null, "test");
    await expect(publishDraft("slotVoices", d.id, null)).rejects.toThrow(/not used \(Abraham, Dec 3\)/);
    const r = await setSlotVoiceAction("cart_cleared", "achird");
    expect(r.ok).toBe(false);
    clearSettingsCache();
    expect((await getSettings()).slotVoices).toBe("");
    // Puck saves, Default removes it again
    expect((await setSlotVoiceAction("cart_cleared", "puck")).ok).toBe(true);
    clearSettingsCache();
    expect(parseSlotVoices((await getSettings()).slotVoices)).toEqual({ cart_cleared: "puck" });
    expect((await setSlotVoiceAction("cart_cleared", "default")).ok).toBe(true);
    clearSettingsCache();
    expect((await getSettings()).slotVoices).toBe("");
  });

  it("is wired where the voice of each line is chosen, and shown on the Recording text list", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("SLOT_VOICE.set(prompts, parseSlotVoices(allSettings.slotVoices))");
    expect(flow.indexOf("slotVoiceNow(SLOT_VOICE.get(ctx.prompts)?.[key]")).toBeGreaterThan(flow.indexOf("if (audio) return void target.play(audio);"));
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/SlotRow.tsx", "utf8")).toContain("data-slot-voice");
  });
});
