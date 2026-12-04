import { describe, expect, it } from "vitest";
import { minutesOf } from "@/lib/clock-time";

/* Audit (Dec 3, 2026, Other): staff type delivery times freely; the calendar sync reads them as minutes of the day. */
describe("minutesOf", () => {
  it("typed times are read as clock times, not as text", () => {
    expect(minutesOf("9:00 AM")).toBeLessThan(minutesOf("10:00 AM"));
    expect(minutesOf("2pm")).toBe(14 * 60);
    expect(minutesOf("12:30 pm")).toBe(12 * 60 + 30);
    expect(minutesOf("12 am")).toBe(0);
    expect(minutesOf("09:00")).toBe(9 * 60);
    expect(minutesOf("morning")).toBe(24 * 60);
    expect(minutesOf("")).toBe(24 * 60);
    expect(minutesOf("13 pm")).toBe(24 * 60);
  });
});
