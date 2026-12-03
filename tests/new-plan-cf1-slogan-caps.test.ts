import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { sloganShown } from "@/lib/slogan-caps";

/* New plan CF-1 (Abraham, Dec 3, 2026, 1:39 PM: conflicts as a switch, today stays the default). */
describe("slogan in capitals: a switch, Off", () => {
  it("Off by default: the slogan in Title Case, exactly as today", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteSloganCapsOn).toBe(false);
    expect(sloganShown("Fun Delivered to Your Door", {})).toEqual({ text: "Fun Delivered to Your Door" });
  });
  it("On: the same words in capitals, Title Case words for screen readers", () => {
    expect(sloganShown("Fun Delivered to Your Door", { siteSloganCapsOn: true })).toEqual({ text: "FUN DELIVERED TO YOUR DOOR", label: "Fun Delivered to Your Door" });
  });
  it("the home page H1 uses it; no uppercase styling (capitals guide)", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain("{slogan.text}</h1>");
    expect(page.replace(/toUpperCase/g, "")).not.toMatch(/\buppercase\b/);
  });
});
