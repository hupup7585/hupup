import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NO_KEY_MOVES_ON } from "@/lib/ivr/no-key"; // Phone Line's list (they own the call flow)
import { SCREENS } from "@/lib/ivr/screens";

const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");

/** The step after the key wait in each screen's handler (what Twilio does on silence). */
const PINNED: Record<string, string> = {
  "added-second": 'return back(vr, "added-menu", { n: 1 }); // no key: on to the keep-shopping line',
  "resume-added": 'return back(vr, "resume-items");',
  directions: 'return afterDirections(vr, ctx); // silence: skip', // Box 49 next (or the total when Box 49 comes first, Checkout Steps)
  "cs-closed": "return vmRecord(vr, live.box, live.x);",
  "phonepay-go": 'return back(vr, "phonepay-go", { o, c: 1 }); // no key: straight on to the payment line',
  "pay-choice": 'return back(vr, "pay-choice-answer", { o, none: 1 });',
  "pay-approved": 'return back(vr, "pay-approved-text", { o }); // no key: on to line 4',
  "promo-consent": 'return back(vr, "goodbye"); // no key within the wait: on to the goodbye',
  hours: 'return hoursEnd(vr, ctx);', // hoursEnd: shortPause, then the main menu (idea #4 adds its offer only when on)
};

describe("new plan 3G item 1d: screens that move on with no key", () => {
  it("every listed screen exists and has a plain-words description", () => {
    for (const [id, words] of Object.entries(NO_KEY_MOVES_ON)) {
      expect(id in SCREENS).toBe(true);
      expect(words.length).toBeGreaterThan(10);
    }
  });

  it("each one matches the call flow today (if this fails, update NO_KEY_MOVES_ON in src/lib/ivr/no-key.ts)", () => {
    for (const id of Object.keys(PINNED)) expect(NO_KEY_MOVES_ON[id], id).toBeTruthy();
    for (const [id, line] of Object.entries(PINNED)) expect(flow, id).toContain(line);
  });

  it("the screen page shows the move-on line instead of 'the screen plays again'", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("NO_KEY_MOVES_ON[id]");
    expect(page).toContain("data-no-key-moves-on");
  });
});
