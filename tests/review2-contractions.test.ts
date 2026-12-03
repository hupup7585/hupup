import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hasContraction } from "@/lib/no-contractions";

/* Hark's Phases 1-3 review, item 12 (Nov 26, 2026): curly apostrophes are contractions too. */
describe("no contractions in spoken wording", () => {
  it.each(["you’re", "don’t", "it’s", "we’ll", "you're", "don't", "it's", "we've", "I’m", "he’d"])("%s is refused", (w) => expect(hasContraction(`Thank you, ${w} all set.`)).toBe(true));
  it.each(["You are all set.", "Let's begin.", "Let’s begin.", "Hup Up Attractions"])("%s passes (no contraction, or the allowed let's)", (t) => expect(hasContraction(t)).toBe(false));
  it("checked wherever spoken prompt text is saved: new slots (and lines added on Phone screens) and Hotline prompts", () => {
    expect(readFileSync("src/lib/custom-slots.ts", "utf8")).toContain("if (hasContraction(text, allowLets) && !input.allowContraction) return { ok: false, message: NO_CONTRACTIONS_MESSAGE };"); // new plan 3B item 2: the Owner's logged override for an approved exception
    expect(readFileSync("src/app/admin/(app)/phone/prompts/actions.ts", "utf8")).toContain("if (def && !def.message && (await spokenContraction(text))) return { ok: false, message: NO_CONTRACTIONS_MESSAGE };"); // deep check Dec 2 item 22: with the Admin "Let's" switch
  });
});

/* Hotline Deep Check A item 60 (Dec 2026): a possessive "'s" is not a contraction, so the approved laser tag
   instructions part 2 ("the other player's vest") can be saved in Admin; "it's", "that's" and the like still are. */
describe("item 60: possessive 's is allowed, contraction 's is not", () => {
  it("the approved laser tag instructions part 2 passes", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.instr_laser_2.text).toContain("player's");
    expect(hasContraction(PROMPTS.instr_laser_2.text)).toBe(false);
  });
  it.each(["the other player's vest", "Abraham's line", "the child’s shoes"])("%s passes", (t) => expect(hasContraction(t)).toBe(false));
  it.each(["it's ready", "that’s all", "there's more", "here's how", "what's next", "he's home"])("%s is refused", (t) => expect(hasContraction(t)).toBe(true));
});
