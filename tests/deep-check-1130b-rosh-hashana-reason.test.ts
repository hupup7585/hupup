import { describe, expect, it } from "vitest";
import { checkEventDate, dayInfo } from "@/lib/jewish-calendar";

/* Deep check Nov 30, 11:58 AM ET, B27: the closed reason on staff screens (New booking, pickup warning) said
   "Rosh Hashana 5787"; it is the day's name only. */
describe("deep check 11:58 B27", () => {
  it("Rosh Hashana without the year", () => {
    expect(dayInfo("2026-09-12").reason).toBe("Rosh Hashana");
    expect(checkEventDate("2026-09-12").message).toBe("We're closed on that day (Rosh Hashana).");
  });
});
