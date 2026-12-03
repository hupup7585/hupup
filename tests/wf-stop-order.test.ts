import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { applyStopOrder, moveStop, parseStopOrder, stopOrderRule } from "@/lib/stop-order";

/* New plan WF-8-5 (Dec 3, 2026): stop order set by hand on Deliveries, per day, behind stopOrderOn (default Off). */
const DAY = "2027-05-12";
const TODAY = "2027-05-10";

describe("WF-8-5 manual stop order", () => {
  it("Off by default, nothing saved", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).stopOrderOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).deliveryStopOrder).toBe("");
  });
  it("moving stop 3 up saves the whole day's order; a reload shows it; Google links follow the list", () => {
    const shown = ["9-pickup", "12-delivery", "15-delivery"];
    const text = moveStop("", DAY, shown, "15-delivery", "up", TODAY);
    expect(parseStopOrder(text)[DAY]).toEqual(["9-pickup", "15-delivery", "12-delivery"]);
    const stops = shown.map((k) => ({ k }));
    expect(applyStopOrder(stops, (s) => s.k, parseStopOrder(text)[DAY]).map((s) => s.k)).toEqual(["9-pickup", "15-delivery", "12-delivery"]);
  });
  it("a new stop not in the saved list comes after, in its time order; the top stop cannot go up", () => {
    const saved = ["12-delivery", "9-pickup"];
    const stops = ["9-pickup", "20-delivery", "12-delivery", "21-delivery"].map((k) => ({ k }));
    expect(applyStopOrder(stops, (s) => s.k, saved).map((s) => s.k)).toEqual(["12-delivery", "9-pickup", "20-delivery", "21-delivery"]);
    expect(parseStopOrder(moveStop("", DAY, ["1-delivery", "2-delivery"], "1-delivery", "up", TODAY))[DAY]).toEqual(["1-delivery", "2-delivery"]);
  });
  it("audit: a move from a page opened earlier keeps someone else's move made meanwhile", () => {
    const shownOld = ["1-delivery", "2-delivery", "3-delivery"];
    const a = moveStop("", DAY, shownOld, "3-delivery", "up", TODAY); // someone: 1, 3, 2
    expect(parseStopOrder(a)[DAY]).toEqual(["1-delivery", "3-delivery", "2-delivery"]);
    const b = moveStop(a, DAY, shownOld, "1-delivery", "down", TODAY); // old page; result keeps 3 before 2
    expect(parseStopOrder(b)[DAY]).toEqual(["3-delivery", "1-delivery", "2-delivery"]);
    const c = moveStop(b, DAY, [...shownOld, "4-pickup"], "4-pickup", "up", TODAY); // a new stop joins at the end, then moves
    expect(parseStopOrder(c)[DAY]).toEqual(["3-delivery", "1-delivery", "4-pickup", "2-delivery"]);
  });
  it("drops days more than 14 days back and bad entries", () => {
    const old = JSON.stringify({ "2027-04-01": ["1-delivery"], "2027-05-01": ["2-pickup"], nope: ["3-delivery"] });
    const text = moveStop(old, DAY, ["4-delivery", "5-delivery"], "5-delivery", "up", TODAY);
    expect(Object.keys(parseStopOrder(text))).toEqual(["2027-05-01", DAY]);
    expect(parseStopOrder('{"2027-05-12": ["x", "7-delivery", "7-delivery"]}')).toEqual({ [DAY]: ["7-delivery"] });
    expect(stopOrderRule("{bad")).toMatch(/Empty, or a list/);
    expect(stopOrderRule("")).toBeNull();
  });
  it("Deliveries uses it only while the switch is on; only the Owner and the Secretary move stops", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("const stops = orderOn ? so.applyStopOrder(byWindow, stopKey, so.parseStopOrder(soSt.deliveryStopOrder)[day]) : byWindow;");
    expect(page).toContain('const canMove = orderOn && (staff.role === "owner" || staff.role === "secretary");');
    const actions = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    expect(actions).toContain('const me = await requireStaff(["owner", "secretary"]);');
  });
});
