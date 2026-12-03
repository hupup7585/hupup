import { describe, expect, it } from "vitest";
import { fridaySpec, nextFriday } from "@/lib/google-friday";
import { chatzosOn } from "@/lib/jewish-calendar";

/* WB-53 (Dec 2, 2026): Friday in Google's hours; default "out" = today. */
const NOW = new Date("2026-12-03T15:00:00Z"); // Thursday
describe("WB-53: Google Friday hours", () => {
  it("out (default): no Friday", () => expect(fridaySpec("out", {}, (i) => chatzosOn(i), NOW)).toBeNull());
  it("weekly: this coming Friday's chatzos (Dec 4, 2026: about 11:50 AM in Kiryas Joel)", () => {
    expect(nextFriday(NOW)).toBe("2026-12-04");
    const f = fridaySpec("weekly", { hoursFridayOpen: "10:30" }, (i) => chatzosOn(i), NOW)!;
    expect(f).toMatchObject({ dayOfWeek: "Friday", opens: "10:30" });
    expect(f.closes >= "11:30" && f.closes <= "12:10").toBe(true);
  });
  it("earliest: never later than any Friday's chatzos this year", () => {
    const f = fridaySpec("earliest", { hoursFridayOpen: "10:30" }, (i) => chatzosOn(i), NOW)!;
    const weekly = fridaySpec("weekly", { hoursFridayOpen: "10:30" }, (i) => chatzosOn(i), new Date("2027-06-30T15:00:00Z"))!;
    expect(f.closes <= weekly.closes).toBe(true);
  });
});
