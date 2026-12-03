import { describe, expect, it } from "vitest";
import { dailyHours, effectiveValueFrom, inHours, parseOptionRules } from "@/lib/setting-options";

// New York is UTC-5 in December
const ny = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00-05:00`);

describe("option rules: a daily hours window (Website, for Admin's one list)", () => {
  it("keeps a good window and leaves out a bad one", () => {
    expect(dailyHours({ from: "18:00", to: "22:00" })).toEqual({ from: "18:00", to: "22:00" });
    for (const bad of [null, "18:00-22:00", { from: "18:00" }, { from: "25:00", to: "22:00" }, { from: "18:00", to: "18:00" }]) expect(dailyHours(bad)).toBeUndefined();
    const [r] = parseOptionRules(JSON.stringify([{ id: "a", key: "siteReviewsOn", value: true, on: true, hours: { from: "8pm", to: "22:00" } }]));
    expect(r.hours).toBeUndefined();
  });
  it("start included, end not; a window past midnight", () => {
    expect(inHours("18:00", { from: "18:00", to: "22:00" })).toBe(true);
    expect(inHours("22:00", { from: "18:00", to: "22:00" })).toBe(false);
    expect(inHours("23:30", { from: "20:00", to: "06:00" })).toBe(true);
    expect(inHours("05:59", { from: "20:00", to: "06:00" })).toBe(true);
    expect(inHours("12:00", { from: "20:00", to: "06:00" })).toBe(false);
  });
  it("a rule applies only inside its hours, New York time", () => {
    const rules = JSON.stringify([{ id: "a", key: "siteReviewsOn", value: true, on: true, hours: { from: "18:00", to: "22:00" } }]);
    expect(effectiveValueFrom(rules, "siteReviewsOn", false, { at: ny("19:15") })).toBe(true);
    expect(effectiveValueFrom(rules, "siteReviewsOn", false, { at: ny("12:00") })).toBe(false);
    expect(effectiveValueFrom(rules, "siteReviewsOn", false, { at: ny("22:00") })).toBe(false);
  });
  it("no hours = any time of day, as before", () => {
    const rules = JSON.stringify([{ id: "a", key: "siteReviewsOn", value: true, on: true }]);
    expect(effectiveValueFrom(rules, "siteReviewsOn", false, { at: ny("03:00") })).toBe(true);
  });
});
