import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { useSimpleStaffPage } from "@/lib/staff-page-choice";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check AD-10 (Q55): the simpler Staff page as the main page, per person, or (default) only with ?new=1. */
const D = SETTING_DEFAULTS as Record<string, unknown>;
const owner = { id: null, name: null };
const leah = { id: 7, name: "Leah" };
describe("AD-10: which Staff page opens", () => {
  it("(a) default: the full page; ?new=1 still opens the simpler one", () => {
    expect(D.staffPageVersion).toBe("full");
    expect(useSimpleStaffPage(D, owner)).toBe(false);
    expect(useSimpleStaffPage(D, owner, "1")).toBe(true);
  });
  it("(b) simple: the simpler page opens; ?new=0 opens the full one", () => {
    const st = { ...D, staffPageVersion: "simple" };
    expect(useSimpleStaffPage(st, owner)).toBe(true);
    expect(useSimpleStaffPage(st, leah, "0")).toBe(false);
  });
  it("(c) per person: by name, staff id or owner", () => {
    const st = { ...D, staffPageVersion: "per_person", staffPageSimpleFor: " leah , owner" };
    expect(useSimpleStaffPage(st, leah)).toBe(true);
    expect(useSimpleStaffPage(st, owner)).toBe(true);
    expect(useSimpleStaffPage(st, { id: 9, name: "Moshe" })).toBe(false);
    expect(useSimpleStaffPage({ ...st, staffPageSimpleFor: "9" }, { id: 9, name: "Moshe" })).toBe(true);
  });
  it("the Staff page uses the choice, and both pages keep the same controls (roles, sign-in rules, devices)", () => {
    const src = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(src).toContain("useSimpleStaffPage(settings as unknown as Record<string, unknown>");
    expect(src.match(/\{rolesSection\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src.match(/\{signInSection\}/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
