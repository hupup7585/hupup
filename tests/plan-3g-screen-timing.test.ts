import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseScreenTiming } from "@/lib/ivr/no-key";
import { formatScreenTiming, screensOfKind, withScreenTiming } from "@/lib/screen-timing-edit";
import { SCREENS } from "@/lib/ivr/screens";
import { areaOf } from "@/lib/ivr/screen-order";

describe("new plan 3G: per-screen waits edited on the Phone screens page", () => {
  it("sets one screen's wait and end, keeping its other values and other screens", () => {
    const r = withScreenTiming("cart: line=no_choice, ending=menu\nbook: wait=9", ["cart"], { wait: 8, end: 120 });
    expect(r.problem).toBeNull();
    const p = parseScreenTiming(r.text);
    expect(p.problem).toBeNull();
    expect(p.screens.cart).toEqual({ wait: 8, end: 120, line: "no_choice", ending: "menu" });
    expect(p.screens.book).toEqual({ wait: 9 });
  });

  it("an empty value goes back to the value for all screens, and a screen with nothing left is dropped", () => {
    const r = withScreenTiming("cart: wait=8", ["cart"], { wait: null, end: null });
    expect(r.problem).toBeNull();
    expect(r.text).toBe("");
  });

  it("refuses values out of range and never changes the list", () => {
    expect(withScreenTiming("", ["cart"], { wait: 1, end: null }).problem).toMatch(/2 to 30/);
    expect(withScreenTiming("", ["cart"], { wait: null, end: 700 }).problem).toMatch(/20 to 600/);
    expect(withScreenTiming("", ["cart"], { wait: 2.5, end: null }).problem).toBeTruthy();
    expect(withScreenTiming("bad line", ["cart"], { wait: 8, end: null }).problem).toMatch(/All Settings/);
  });

  it("the default list is empty, so the phone is unchanged until the Owner saves", () => {
    expect(formatScreenTiming({})).toBe("");
  });

  it("'of this kind' is this screen plus every key screen in the same group", () => {
    const kind = screensOfKind("cart");
    expect(kind[0]).toBe("cart");
    for (const x of kind.slice(1)) {
      expect(areaOf(x)).toBe(areaOf("cart"));
      expect(SCREENS[x].keys.length).toBeGreaterThan(0);
    }
  });

  it("the action is Owner only and writes the setting with a history row", () => {
    const src = readFileSync("src/app/admin/(app)/phone/screens/actions.ts", "utf8");
    const fn = src.slice(src.indexOf("export async function setScreenTimingAction"));
    expect(fn).toContain("await requireOwner()");
    expect(fn).toContain('saveSetting("phoneScreenTiming"');
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("Apply to All Screens of This Kind");
  });
});
