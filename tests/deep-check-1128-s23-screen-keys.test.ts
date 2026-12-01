import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SCREENS, screenForChoice } from "@/lib/ivr/screens";

/* Deep check Nov 28, 2026 S23: a key the Owner sets in Admin on one screen must never fire on another screen that sends
 * its keys to the same step (the date step and nearest-date; attraction and attraction-options; typed, heard and
 * readback). Each such screen marks its key address. */
const q = (o: Record<string, string> = {}) => new URLSearchParams(o);

describe("deep check Nov 28 S23: screens sharing one key step", () => {
  it("each shared key step finds the screen the key came from", () => {
    expect(screenForChoice("date-heard", q({ p: "4" }))).toBe("date");
    expect(screenForChoice("date-heard", q({ p: "4", s: "n" }))).toBe("nearest-date");
    expect(screenForChoice("attraction-after", q({ m: "i", t: "1" }))).toBe("attraction");
    expect(screenForChoice("attraction-after", q({ m: "i", t: "1", s: "o" }))).toBe("attraction-options");
    expect(screenForChoice("confirm", q({ f: "name" }))).toBe("heard");
    expect(screenForChoice("confirm", q({ f: "name", t: "1" }))).toBe("typed");
    expect(screenForChoice("confirm", q({ f: "name", t: "1", s: "rb" }))).toBe("readback");
    expect(screenForChoice("confirm", q({ f: "name", s: "rb" }))).toBe("readback");
  });
  it("every key step shared by several screens is told apart (a new shared screen fails here)", () => {
    const by: Record<string, string[]> = {};
    for (const [s, x] of Object.entries(SCREENS)) if (x.choice) (by[x.choice] ??= []).push(s);
    const tries = [q(), q({ s: "n" }), q({ s: "o" }), q({ s: "rb" }), q({ t: "1" }), q({ m: "l" }), q({ m: "i" })];
    for (const [choice, screens] of Object.entries(by)) {
      if (screens.length < 2) continue;
      const found = new Set(tries.map((t) => screenForChoice(choice, t)));
      for (const s of screens) expect(found, `${choice}: ${s}`).toContain(s);
    }
  });
  it("the secondary screens mark their key address in the call flow", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain('url("date-heard", { p: p.id, s: "n"'); // Hotline A item 45 adds the date (n) after s
    expect(flow).toContain('url("attraction-after", { m, t, s: "o" })');
    expect(flow).toContain('url("confirm", { f, t: typed ? 1 : undefined, s: "rb" })');
  });
});
