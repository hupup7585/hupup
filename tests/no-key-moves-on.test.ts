import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NO_KEY_MOVES_ON } from "@/lib/ivr/no-key";
import { SCREENS } from "@/lib/ivr/screens";

/* New plan 3G item 1d (for Main's Phone screens page): the screens that move on when no key is pressed. Each is a real
   screen, and its step's last line (what runs when no key comes) is not one of the "play again" helpers. */
const flow = readFileSync("src/lib/ivr/flow.ts", "utf8").split("\n");
function noKeyLine(id: string) {
  const head = new RegExp(`^  (async )?("${id}"|${/^[a-z]+$/.test(id) ? id : "@@"})\\(ctx`);
  const i = flow.findIndex((l) => head.test(l));
  let j = i + 1;
  while (j < flow.length && !/^ {2}\},?$/.test(flow[j])) j++;
  return flow.slice(i, j).filter((l) => /^ {4}return /.test(l)).at(-1) ?? "";
}

describe("NO_KEY_MOVES_ON", () => {
  it("every entry is a screen whose no-key path moves on, never the play-again helpers", () => {
    for (const id of Object.keys(NO_KEY_MOVES_ON)) {
      expect(SCREENS[id], id).toBeTruthy();
      const last = noKeyLine(id);
      expect(last, id).not.toBe("");
      expect(last, id).not.toMatch(/repeatMenu|bookNoInput|idleNoKey|noInput\(/);
    }
  });
  it("the screens Abraham named: box 25 replays (the laser and ocean key 9 offers are part of it); the others move on", () => {
    expect(noKeyLine("added-menu")).toMatch(/noInput\(vr, ctx, "added-menu"/);
    expect(NO_KEY_MOVES_ON["added-menu"]).toBeUndefined();
    for (const id of ["added-second", "phonepay-go", "directions", "pay-approved", "promo-consent", "hours", "resume-added", "cs-closed"]) expect(NO_KEY_MOVES_ON[id], id).toBeTruthy();
  });
});
