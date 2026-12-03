import { describe, expect, it } from "vitest";
import { PROMPTS } from "@/lib/ivr/prompts";
import { recordingLibrary } from "@/lib/recording-library";

/**
 * New plan 3F item 2 (the Recordings library lists every recording slot that exists): a recording line added to the
 * phone line must show up in the library, with its words and where it plays, or the Owner cannot find or record it.
 */
describe("3F item 2: every recording slot is in the Recordings library", () => {
  const lib = recordingLibrary();
  const keys = new Set(lib.map((e) => e.key));

  it("every line the phone can play is listed", () => {
    const missing = Object.keys(PROMPTS).filter((k) => !keys.has(k));
    expect(missing, "add these to the Recordings library").toEqual([]);
  });

  it("no slot is listed twice", () => {
    expect(lib.length).toBe(keys.size);
  });
});
