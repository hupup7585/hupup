import { describe, expect, it } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:19 PM ET: NO short forms (contractions) in any phone line. cart_empty had "Let's start
 * shopping!" (allowed as an exception since Nov 22), which did not match its recording ("Let us start shopping!"), so
 * the recording alert listed it. The approved words are back, and every phone line is checked here.
 */
import { PROMPTS } from "@/lib/ivr/prompts";
import { shortForm, validateWording, PromptError } from "@/lib/prompt-versions";

// "it's", "we'll", "don't", "let's", "can't", "I'm", "you're", "they've", "we'd"; possessives ("anyone's") are fine
const CONTRACTION = /\b(?:[A-Za-z]+['’](?:ll|re|ve|m|d|t)|(?:it|that|there|here|what|let|he|she|who|where|how|when|why)['’]s)\b/i;

describe("No contractions in any phone line (Abraham, Nov 30, 2026, 10:19 PM ET)", () => {
  it("every phone line's words are spelled out", () => {
    const bad = (Object.entries(PROMPTS) as [string, { text: string; message?: boolean }][]).filter(([, d]) => !d.message && CONTRACTION.test(d.text)).map(([k, d]) => `${k}: ${d.text}`);
    expect(bad).toEqual([]);
  });

  it("cart_empty is back to the approved words, which its recording says", () => {
    expect(PROMPTS.cart_empty.text).toBe("Your shopping cart is empty right now. Let us start shopping!");
  });

  it("consent_stopped keeps the approved words (\"To get messages again\")", () => {
    expect(PROMPTS.consent_stopped.text).toBe("This number has opted out of our messages. To get messages again, text the word START to 8 4 5 4 1 5 7 5 8 5.");
  });

  it("Admin refuses a short form in any line, Let's included", () => {
    expect(shortForm("Let's start shopping!")).toBe("Let's");
    for (const key of ["cart_empty", "cart_cleared", "field_unclear", "went_wrong"]) expect(() => validateWording(key, "Sorry. Let's try again.")).toThrow(PromptError);
    expect(validateWording("cart_empty", "Your shopping cart is empty right now. Let us start shopping!")).toContain("Let us");
  });
});
