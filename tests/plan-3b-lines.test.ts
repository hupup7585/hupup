import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SCREENS } from "@/lib/ivr/screens";

/* New plan 3B items 1d-e and 4 (Abraham, Dec 2, 2026): each line shows its recording (file name, size) with a play
   button, and a line used on several screens says so with links. */
describe("Phone screens lines", () => {
  const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
  it("shows the recording file and a play button", () => {
    expect(page).toContain("data-line-recording");
    expect(page).toContain("<audio controls preload=\"none\" src={promptRecordingLink(");
  });
  it("marks shared lines; the go-back line is on many screens", () => {
    expect(page).toContain("data-line-shared");
    expect(Object.keys(SCREENS).filter((x) => SCREENS[x].lines.includes("book_back")).length).toBeGreaterThan(5);
  });
});

describe("Recordings library: retired slots (3F item 9)", () => {
  it("lists retired slots as Not Used", () => {
    const lib = readFileSync("src/app/admin/(app)/phone/library/page.tsx", "utf8");
    expect(lib).toContain("data-library-retired");
    expect(lib).toContain("retiredCustomSlots()");
  });
});

describe("Text changed after the recording (3F item 10)", () => {
  it("flags only a real change of words", async () => {
    const { textChangedSinceRecording } = await import("@/lib/ivr/screen-order");
    expect(textChangedSinceRecording("To go back, press star.", "To go back, press star.")).toBe(false);
    expect(textChangedSinceRecording("To  go back,  press star. ", "to go back, press star.")).toBe(false);
    expect(textChangedSinceRecording("To go back, press the star key.", "To go back, press star.")).toBe(true);
    expect(textChangedSinceRecording("Anything", null)).toBe(false);
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("The text changed after this recording. Make a new recording.");
  });
});

describe("Combined recordings (3C items 2 and 4)", () => {
  it("lists the lines a combined recording covers and says when it no longer matches", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("data-combo-covers");
    expect(page).toContain("The combined recording no longer matches this screen. Make a new combined recording.");
  });
});

describe("Test This Screen labels every pause length (Phone Line 9A item 7)", () => {
  it("names the 750 ms file and the silence link pauses", async () => {
    const { describeTwiml } = await import("@/lib/ivr/screen-preview");
    const xml = "<Response><Play>https://x/audio/pause-500ms.wav</Play><Play>https://x/audio/pause-750ms.wav</Play><Play>https://x/api/voice-audio/silence/1200</Play><Play>https://x/audio/pause-300ms.wav</Play></Response>";
    expect(describeTwiml(xml).map((s) => s.text)).toEqual(["Half-second pause", "Three-quarter-second pause", "Pause of 1.2 seconds", "Pause of 0.3 seconds"]);
  });
});
