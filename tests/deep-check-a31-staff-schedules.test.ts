import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseSchedules, schedulesOn, workingOn, worksOn } from "@/lib/staff-schedules";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check A-31 (Abraham, Dec 2, 2026, 8:40 PM ET): staff schedules. Off by default; a note, never a block. */
const list = parseSchedules("Moshe: Sun, Mon, Tue | off 2026-12-15\nLeah: | off 2026-12-14\nbad line");
describe("A-31: staff schedules", () => {
  it("default off", () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect(schedulesOn(D)).toBe(false);
    expect(D.staffSchedules).toBe("");
  });
  it("parses days and days off; no line = working", () => {
    expect(list).toEqual([{ name: "Moshe", days: [0, 1, 2], off: ["2026-12-15"] }, { name: "Leah", days: null, off: ["2026-12-14"] }]);
    expect(worksOn(list, "moshe", "2026-12-13")).toBe(true); // Sunday
    expect(worksOn(list, "Moshe", "2026-12-15")).toBe(false); // Tuesday, a day off
    expect(worksOn(list, "Moshe", "2026-12-16")).toBe(false); // Wednesday, not a working day
    expect(worksOn(list, "Leah", "2026-12-14")).toBe(false);
    expect(worksOn(list, "Leah", "2026-12-16")).toBe(true);
    expect(worksOn(list, "Yossi", "2026-12-16")).toBe(true);
    expect(workingOn(list, ["Moshe", "Leah", "Yossi"], "2026-12-14")).toEqual(["Moshe", "Yossi"]);
  });
  it("Deliveries marks, assigning notes (still saves), the Calendar shows who works", () => {
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("data-driver-off");
    const a = readFileSync("src/app/admin/(app)/orders/[id]/driver-actions.ts", "utf8");
    expect(a).toContain("is off on ${day} by the staff schedule.");
    // the note (default) comes after the stop is saved; Admin idea #5's refusal (staffScheduleBlockOff, Off) comes before
    expect(a.indexOf("await assignDriver(orderId, stop")).toBeLessThan(a.indexOf("Saved, but ${u.name} is off on ${day} by the staff schedule."));
    expect(readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8")).toContain("data-working");
  });
});
