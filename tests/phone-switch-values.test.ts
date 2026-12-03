import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { switchValue, withSafeSwitches } from "@/lib/ivr/settings-bools";
import { SETTING_DEFAULTS, type Settings } from "@/lib/settings";

/* Phone Line audit (Dec 3, 2026): every on/off switch the phone reads treats text "false" and "0" as Off. */
describe("phone switch values", () => {
  it("text and numbers are read as on or off; anything else keeps the default", () => {
    for (const v of [false, "false", "FALSE", "0", 0, "off", "no", "", " false "]) expect(switchValue(v, true)).toBe(false);
    for (const v of [true, "true", "1", 1, "on", "yes"]) expect(switchValue(v, false)).toBe(true);
    expect(switchValue("maybe", true)).toBe(true);
    expect(switchValue(null, false)).toBe(false);
    expect(switchValue(undefined, true)).toBe(true);
  });
  it("every switch setting is fixed; text settings are left as they are", () => {
    const raw = { ...SETTING_DEFAULTS, callRecording: "false", staffHoldMusicOn: "0", phoneCatsMore: "true", phoneQtyAsk: "false" } as unknown as Settings;
    const s = withSafeSwitches(raw) as Record<string, unknown>;
    expect(s.callRecording).toBe(false);
    expect(s.staffHoldMusicOn).toBe(false);
    expect(s.phoneCatsMore).toBe(true);
    expect(s.phoneQtyAsk).toBe("false"); // a text setting, not a switch
  });
  it("the phone flow reads every setting through it", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toContain("const getSettings = async () => withSafeSwitches(await getSettingsRaw());");
    expect(src.match(/getSettingsRaw\(/g)?.length).toBe(1);
  });
});
