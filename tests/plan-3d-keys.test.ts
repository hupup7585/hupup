import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* New plan 3D items 3 and 5 (Abraham, Dec 2, 2026): star and pound shown as locked rows; changing a key that works
   today needs the Owner's confirmation. */
describe("Phone screens keys", () => {
  const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
  const actions = readFileSync("src/app/admin/(app)/phone/screens/actions.ts", "utf8");
  it("shows star and pound as locked rows", () => {
    expect(page).toContain('data-key-locked="star"');
    expect(page).toContain('data-key-locked="pound"');
  });
  it("refuses to change a built key without the confirm tick", () => {
    expect(page).toContain('name="confirmChange"');
    expect(actions).toMatch(/SCREENS\[screen\]\?\.keys \?\? ""\)\.includes\(v\("key"\)\) && fd\.get\("confirmChange"\) !== "on"/);
    expect(actions).toContain("works today. Callers who press it will get the new action.");
  });
  it("the screen map is not counted as a place that plays recordings", () => {
    expect(readFileSync("scripts/recording-usage.mjs", "utf8")).toContain("src/lib/ivr/screen-graph.generated.ts");
  });
});

describe("Save feedback on Phone screens (3A item 7)", () => {
  it("every button on a screen shows Saving... while it works; then green Saved, or red Not saved", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).not.toMatch(/<button /);
    expect(page.match(/<SubmitButton /g)?.length).toBeGreaterThanOrEqual(9);
    expect(page).toContain("data-save-ok");
    expect(page).toContain("Not saved. Please try again.");
    expect(readFileSync("src/components/staff/SubmitButton.tsx", "utf8")).toContain("disabled={pending || disabled}");
  });
});

describe("Waits and timers on each screen (3A item 3d, 3G)", () => {
  it("shows the screen's wait, no-key and wrong-key rules from Phone: timing, with its own values when set", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("data-screen-timing");
    expect(page).toContain("noKeyRules(allSettings");
    expect(page).toContain("this screen's own value");
  });
});

describe("Two-digit keys on long lists (3D item 8)", () => {
  it("shows keys 10, 11 and 12 as their own rows on the long-list screens", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("data-key-two-digit");
    expect(page).toContain('["category", "balloons", "balloon-key", "remove"]');
  });
});
