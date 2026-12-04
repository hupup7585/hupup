import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { formatSchedules, parseSchedules, scheduleBlocksOff, scheduleEditorOn, schedulesFromForm, worksOn } from "@/lib/staff-schedules";

/* Admin idea #5 (Dec 4, 2026): staff schedule grid editor, routes per staff, and the option to refuse a stop for
   someone off. Switches staffScheduleEditorOn and staffScheduleBlockOff, both Off (today: text in All Settings, a note). */
const D = SETTING_DEFAULTS as Record<string, unknown>;
const form = (m: Record<string, string | string[]>) => ({
  get: (k: string) => (Array.isArray(m[k]) ? (m[k] as string[])[0] : m[k]) ?? null,
  getAll: (k: string) => (Array.isArray(m[k]) ? (m[k] as string[]) : m[k] != null ? [m[k] as string] : []),
});

describe("Admin idea #5: staff schedule", () => {
  it("both new switches start Off, are in All Settings and explained", () => {
    for (const k of ["staffScheduleEditorOn", "staffScheduleBlockOff"]) {
      expect(D[k], k).toBe(false);
      expect(configDef(k)?.mode, k).toBe("edit");
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
    expect(scheduleEditorOn(D)).toBe(false);
    expect(scheduleBlocksOff(D)).toBe(false);
    expect(scheduleBlocksOff({ staffScheduleBlockOff: true })).toBe(false); // needs schedules on too
    expect(scheduleBlocksOff({ staffSchedulesOn: true, staffScheduleBlockOff: true })).toBe(true);
  });
  it("the grid writes the same text the schedules already read (round trip)", () => {
    const list = schedulesFromForm(form({ "name.0": "Moshe", "day.0": ["0", "1", "2"], "off.0": "2026-12-10, 2026-12-11", "name.1": "Yoel", "name.2": "Bad: name", "day.2": "1" }), 3);
    const text = formatSchedules(list);
    expect(text).toBe("Moshe: Sun, Mon, Tue | off 2026-12-10, 2026-12-11\nYoel:");
    const back = parseSchedules(text);
    expect(back[0]).toEqual({ name: "Moshe", days: [0, 1, 2], off: ["2026-12-10", "2026-12-11"] });
    expect(worksOn(back, "Moshe", "2026-12-10")).toBe(false);
    expect(worksOn(back, "Moshe", "2026-12-06")).toBe(true); // a Sunday
    expect(worksOn(back, "Moshe", "2026-12-09")).toBe(false); // a Wednesday
    expect(worksOn(back, "Yoel", "2026-12-09")).toBe(true); // no days = every day
  });
  it("all seven days ticked is the same as every day", () => {
    expect(formatSchedules(schedulesFromForm(form({ "name.0": "Leah", "day.0": ["0", "1", "2", "3", "4", "5", "6"] }), 1))).toBe("Leah:");
  });
  it("the driver choice refuses only while the block option is on, before the stop is saved", () => {
    const a = readFileSync("src/app/admin/(app)/orders/[id]/driver-actions.ts", "utf8");
    const i = a.indexOf("sch.scheduleBlocksOff(st)");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(a.indexOf("await assignDriver(orderId, stop"));
    expect(a).toContain("driver not saved: ${u.name} is off on ${day} by the staff schedule.");
  });
  it("the page saves only while the editor switch is on and is Owner only", () => {
    const act = readFileSync("src/app/admin/(app)/owner-settings/staff-schedule/actions.ts", "utf8");
    expect(act).toContain("requireOwner(BACK)");
    expect(act).toContain("if (!sch.scheduleEditorOn(st)) redirect(");
    const page = readFileSync("src/app/admin/(app)/owner-settings/staff-schedule/page.tsx", "utf8");
    expect(page).toContain('requireOwner("/admin/owner-settings/staff-schedule")');
    expect(page).toContain("data-staff-schedule-off");
  });
});
