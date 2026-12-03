import { describe, expect, it } from "vitest";

/* CR-B80 (Complete Rental System spec 10.1, conflict): the specification's greeting is "Hi! Thank you for calling Hup Up
   Attractions, bringing something special to every occasion!". The live greeting is Abraham's approved recording with
   the same words (only the punctuation differs, which a caller cannot hear), so nothing is switched; the words stay
   editable on Hotline prompts and any change waits for his approval. */
import { PROMPTS } from "@/lib/ivr/prompts";

const words = (t: string) => t.toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter(Boolean);
const SPEC = "Hi! Thank you for calling Hup Up Attractions, bringing something special to every occasion!";

describe("CR-B80: the greeting", () => {
  it("the live greeting has exactly the specification's words", () => {
    expect(words(PROMPTS.greeting.text)).toEqual(words(SPEC));
  });
  it("it is the approved line, not a draft (a change goes through Hotline prompts and waits for approval)", () => {
    expect((PROMPTS.greeting as { pending?: boolean }).pending).not.toBe(true);
  });
});
