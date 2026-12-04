import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACHIRD_EVERYWHERE_REFUSAL, effectiveVoiceMode, voiceForPart, voiceModeRefusal } from "@/lib/voice-mode";
import { SLOT_ACHIRD_REFUSAL, slotVoiceNow, slotVoicesRefusal } from "@/lib/slot-voices";
import { CHOICE_INFO } from "@/lib/choice-info";
import { DEFAULT_VOICE, safeVoice } from "@/lib/config";

/* P24 (Abraham, Dec 3, 2026, 9:50 PM ET): the hotline voice is Puck forever; Achird is never used. */
describe("P24: Puck forever", () => {
  it("the computer voice is Puck, and an Achird voice name falls back to Puck", () => {
    expect(DEFAULT_VOICE).toBe("Google.en-US-Chirp3-HD-Puck");
    expect(safeVoice("Google.en-US-Chirp3-HD-Achird")).toBe(DEFAULT_VOICE);
    expect(safeVoice(undefined)).toBe(DEFAULT_VOICE);
  });
  it("Achird everywhere never plays and is always refused, even with the paid Google voice on", () => {
    for (const g of [false, true]) {
      expect(effectiveVoiceMode("achird_everywhere", g)).toBe("puck_until_all");
      expect(voiceForPart("fixed_unrecorded", "achird_everywhere", g)).toBe("computer_voice");
      expect(voiceModeRefusal("achird_everywhere", g)).toBe(ACHIRD_EVERYWHERE_REFUSAL);
      expect(slotVoicesRefusal('{"cart_cleared":"achird"}', g)).toBe(SLOT_ACHIRD_REFUSAL);
      expect(slotVoiceNow("achird", g)).toBeNull();
    }
    expect(ACHIRD_EVERYWHERE_REFUSAL).toContain("not used (Abraham, Dec 3)");
  });
  it("every Admin selector labels Achird 'Not Used (Abraham, Dec 3)'", () => {
    expect(CHOICE_INFO.voiceSwitchMode.achird_everywhere.label).toBe("Achird: Not Used (Abraham, Dec 3)");
    expect(CHOICE_INFO.nameVoice["en-US-Chirp3-HD-Achird"].label).toBe("Achird: Not Used (Abraham, Dec 3)");
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/SlotRow.tsx", "utf8")).toContain('<option value="achird" disabled>Achird: Not Used (Abraham, Dec 3)</option>');
    const sw = readFileSync("src/app/admin/(app)/phone/prompts/slots/VoiceSwitches.tsx", "utf8");
    expect(sw).toContain("Achird for the whole line: Not used (Abraham, Dec 3)");
    expect(sw).toContain("disabled={pending || !p.achird}");
  });
  it("the old 'Achird for the whole line' switch can no longer be turned on (turning it off still works)", () => {
    const a = readFileSync("src/app/admin/(app)/phone/prompts/slots/actions.ts", "utf8");
    expect(a).toMatch(/if \(on\) return \{ ok: false, message: "Achird cannot be turned on: it is not used \(Abraham, Dec 3\)/);
  });
  it("the Google voice for names and live lines never uses a saved Achird", () => {
    expect(readFileSync("src/lib/name-voice.ts", "utf8")).toContain('v !== "en-US-Chirp3-HD-Achird"');
  });
});
