import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { OWNER_ALERT_LIST, EMPTY_ALERTS, routeOf } from "@/lib/owner-alert-routes";
import { CODE_SWITCHES } from "@/lib/code-switches";
import { PAID_SWITCHES } from "@/lib/feature-approvals";
import { filterSwitchRows, switchBoardRows, switchCounts } from "@/lib/switch-board";

/* Admin ideas #14 and #15 (Dec 4, 2026): the switch board, every On/Off switch with its status, and search. */
const build = (st: Record<string, unknown>, alertsOn: Record<string, boolean> = {}) =>
  switchBoardRows(
    configDefs(),
    st,
    { list: OWNER_ALERT_LIST, routeOf: (id) => (id in alertsOn ? { on: alertsOn[id], via: "email", staff: [] } : routeOf(EMPTY_ALERTS, id)) },
    { list: CODE_SWITCHES, value: (_id, today) => today },
    PAID_SWITCHES,
  );

describe("Switch board", () => {
  it("lists every true/false setting, every Owner alert and every code switch", () => {
    const rows = build(SETTING_DEFAULTS as never);
    const boolKeys = configDefs().filter((d) => d.type === "bool").map((d) => d.key);
    for (const k of boolKeys) expect(rows.some((r) => r.source === "setting" && r.key === k), k).toBe(true);
    expect(rows.filter((r) => r.source === "alert")).toHaveLength(OWNER_ALERT_LIST.length);
    expect(rows.filter((r) => r.source === "code")).toHaveLength(CODE_SWITCHES.length);
    expect(boolKeys.length).toBeGreaterThan(400);
  });
  it("with the starting values nothing shows as changed", () => {
    expect(switchCounts(build(SETTING_DEFAULTS as never)).changed).toBe(0);
  });
  it("shows a switch turned on as On and changed, a paid one as Costs Money", () => {
    const rows = build({ ...(SETTING_DEFAULTS as object), seasonRulesOn: true, studioPhoneRecordOn: true });
    expect(rows.find((r) => r.key === "seasonRulesOn")).toMatchObject({ on: true, startOn: false, changed: true });
    expect(rows.find((r) => r.key === "studioPhoneRecordOn")).toMatchObject({ on: true, paid: true });
    const before = switchCounts(build(SETTING_DEFAULTS as never));
    expect(switchCounts(rows)).toMatchObject({ changed: 2, paidOn: before.paidOn + 1 });
  });
  it("search and filters: by words, On, Off, changed, paid, kind and section", () => {
    const rows = build({ ...(SETTING_DEFAULTS as object), seasonRulesOn: true });
    expect(filterSwitchRows(rows, { q: "season rules" }).map((r) => r.key)).toContain("seasonRulesOn");
    expect(filterSwitchRows(rows, { state: "changed" }).map((r) => r.key)).toEqual(["seasonRulesOn"]);
    expect(filterSwitchRows(rows, { state: "on" }).every((r) => r.on)).toBe(true);
    expect(filterSwitchRows(rows, { state: "off" }).every((r) => !r.on)).toBe(true);
    expect(filterSwitchRows(rows, { state: "paid" }).every((r) => r.paid)).toBe(true);
    expect(filterSwitchRows(rows, { source: "alert" }).every((r) => r.source === "alert")).toBe(true);
    expect(filterSwitchRows(rows, { group: "Bookings" }).every((r) => r.group === "Bookings")).toBe(true);
    expect(filterSwitchRows(rows, { q: "zzzz no such switch" })).toEqual([]);
  });
  it("each row links to the page that changes it; the board itself changes nothing", () => {
    const rows = build(SETTING_DEFAULTS as never);
    expect(rows.find((r) => r.key === "recordingStudio")!.href).toBe("/admin/phone/studio");
    expect(rows.find((r) => r.key === "seasonRulesOn")!.href).toBe("/admin/config?q=seasonRulesOn");
    const page = readFileSync("src/app/admin/(app)/owner-settings/switch-board/page.tsx", "utf8");
    expect(page).toMatch(/requireOwner/);
    expect(page).not.toMatch(/"use server"|saveSetting|<form[^>]*method="post"/);
  });
});
