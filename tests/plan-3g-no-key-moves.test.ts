import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NO_KEY_MOVES_ON } from "@/lib/screen-no-key-moves";
import { SCREENS } from "@/lib/ivr/screens";

const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");

/** The step after the key wait in each screen's handler (what Twilio does on silence). */
const PINNED: Record<string, string> = {
  "added-second": 'return back(vr, "added-menu", { n: 1 }); // no key: on to the keep-shopping line',
  "resume-added": 'return back(vr, "resume-items");',
  directions: 'return back(vr, "sms-consent"); // silence: skip',
  "cs-closed": "return vmRecord(vr, live.box, live.x);",
  "phonepay-go": 'return back(vr, "phonepay-go", { o, c: 1 }); // no key: straight on to the payment line',
  "pay-choice": 'return back(vr, "pay-choice-answer", { o, none: 1 });',
  "pay-approved": 'return back(vr, "pay-approved-text", { o }); // no key: on to line 4',
  "promo-consent": 'return back(vr, "goodbye"); // no key within the wait: on to the goodbye',
  hours: 'shortPause(vr);\n    return back(vr, "menu");',
};

describe("new plan 3G item 1d: screens that move on with no key", () => {
  it("every listed screen exists and has a plain-words description", () => {
    for (const [id, m] of Object.entries(NO_KEY_MOVES_ON)) {
      expect(id in SCREENS).toBe(true);
      expect(m.words.length).toBeGreaterThan(10);
    }
  });

  it("each one matches the call flow today (if this fails, update src/lib/screen-no-key-moves.ts)", () => {
    expect(Object.keys(PINNED).sort()).toEqual(Object.keys(NO_KEY_MOVES_ON).sort());
    for (const [id, line] of Object.entries(PINNED)) expect(flow, id).toContain(line);
  });

  it("the screen page shows the move-on line instead of 'the screen plays again'", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("NO_KEY_MOVES_ON[id]");
    expect(page).toContain("data-no-key-moves-on");
  });
});
