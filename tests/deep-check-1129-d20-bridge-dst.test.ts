import { describe, expect, it } from "vitest";
import { parseWhen } from "@/lib/sola-bridge";

/* Deep check Nov 29 08:58 D20: the Sola bridge date filter takes New York's offset at NOON of the day, so on the two clock-change
   days the day's start is an hour off (midnight is still the old offset). */
describe("D-time-2 parseWhen on clock-change days", () => {
  it("Sun Mar 14, 2027 starts at 00:00 EST = 05:00 UTC", () => {
    expect(parseWhen("2027-03-14")!.toISOString()).toBe("2027-03-14T05:00:00.000Z"); // before the fix: an hour off
  });
  it("Sun Nov 7, 2027 starts at 00:00 EDT = 04:00 UTC", () => {
    expect(parseWhen("2027-11-07")!.toISOString()).toBe("2027-11-07T04:00:00.000Z"); // before the fix: an hour off
  });
});
