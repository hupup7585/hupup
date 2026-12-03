import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ALSO_KEY_STEPS, LOCKED_KEY_STEPS, SCREENS, SCREEN_BY_CHOICE } from "@/lib/ivr/screens";

/**
 * New plan 3A item 1 (Phone screens: one page for every screen): every step in the call flow that waits for a key
 * must be on the Phone screens list, or the Owner cannot see or edit it. A new key step that is not listed fails here.
 * A key step inside another screen is listed in ALSO_KEY_STEPS (shown on its parent's page); the Shabbos and Yom Tov
 * closing hold steps are LOCKED_KEY_STEPS (3J item 5). own-screen-choice is the Owner's own screens (their own section).
 */
const OWN = ["own-screen-choice"];

describe("3A item 1: every key step in the call flow is on the Phone screens list", () => {
  const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
  const targets = [...new Set([...flow.matchAll(/keypad\((?:vr|g|[a-z]+), url\("([a-z0-9-]+)"/g)].map((m) => m[1]))];

  it("finds the key steps in the flow", () => {
    expect(targets.length).toBeGreaterThan(50);
  });

  it("each key step is a screen's key step, a second key step, an Owner screen, or locked", () => {
    const unlisted = targets.filter((c) => !(c in SCREEN_BY_CHOICE) && !(c in ALSO_KEY_STEPS) && !(c in LOCKED_KEY_STEPS) && !OWN.includes(c));
    expect(unlisted, "add these key steps to src/lib/ivr/screens.ts").toEqual([]);
  });

  it("second key steps point at real screens and are still in the flow; they never place Owner keys", () => {
    for (const [step, a] of Object.entries(ALSO_KEY_STEPS)) {
      expect(a.screen in SCREENS).toBe(true);
      expect(targets).toContain(step);
      expect(step in SCREEN_BY_CHOICE).toBe(false);
    }
    for (const step of Object.keys(LOCKED_KEY_STEPS)) expect(targets).toContain(step);
  });

  it("the parent screen page shows its second key steps", () => {
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("data-also-key-steps");
  });
});
