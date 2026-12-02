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
