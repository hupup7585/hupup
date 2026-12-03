import { describe, expect, it } from "vitest";
import { SCREENS } from "@/lib/ivr/screens";
import { SCREEN_EXPLANATIONS } from "@/lib/ivr/screen-explanations";
import { PROMPTS } from "@/lib/ivr/prompts";

/**
 * New plan 3A item 3 (each screen says what it does, in plain words) and 3F (every line is a recording slot): a screen
 * added to the Phone screens list must come with its explanation, and every line it lists must be a real slot.
 * PLACEHOLDERS are parts the call flow fills in another way (key 7 reads the Hours page lines).
 */
const PLACEHOLDERS = ["hours_lines"];

describe("3A item 3: every Phone screen is explained, and its lines are real recording slots", () => {
  it("each screen has a plain-words explanation and where the caller hears it", () => {
    const missing = Object.keys(SCREENS).filter((id) => !SCREEN_EXPLANATIONS[id]?.what || !SCREEN_EXPLANATIONS[id]?.where);
    expect(missing, "add these to src/lib/ivr/screen-explanations.ts").toEqual([]);
  });

  it("each line a screen lists is a recording slot (or a known placeholder)", () => {
    const bad = Object.entries(SCREENS).flatMap(([id, s]) => s.lines.filter((l) => !(l in PROMPTS) && !PLACEHOLDERS.includes(l)).map((l) => `${id}: ${l}`));
    expect(bad).toEqual([]);
  });
});
