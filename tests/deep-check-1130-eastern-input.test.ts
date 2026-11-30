import { describe, expect, it } from "vitest";
import { easternInput } from "@/lib/eastern-input";

const ny = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

describe("Deep check Nov 30 W: Inbox scheduled send / snooze time typed on clock-change days", () => {
  it.each([
    ["2027-03-14T05:00", "Mar 14, 5:00 AM"],
    ["2027-03-14T01:30", "Mar 14, 1:30 AM"],
    ["2027-11-07T05:00", "Nov 7, 5:00 AM"],
    ["2026-12-01T09:00", "Dec 1, 9:00 AM"],
  ])("%s stays %s", (v, want) => {
    expect(ny(easternInput(v)!)).toBe(want);
  });
  it("not valid: null", () => {
    expect(easternInput("")).toBeNull();
    expect(easternInput("2027-03-14 05:00")).toBeNull();
  });
});
