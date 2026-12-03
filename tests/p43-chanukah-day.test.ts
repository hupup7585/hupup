import { describe, it, expect } from "vitest";
import { spokenDate, withCallOpts } from "@/lib/ivr/flow";
import { chanukahDayNumber } from "@/lib/hup-calendar/day-names";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("P43: a Chanukah date is read with its day", () => {
  it("knows the eight days of Chanukah 2026 (day one is Saturday, December 5)", () => {
    expect(chanukahDayNumber("2026-12-04")).toBeNull();
    expect(chanukahDayNumber("2026-12-05")).toBe(1);
    expect(chanukahDayNumber("2026-12-06")).toBe(2);
    expect(chanukahDayNumber("2026-12-12")).toBe(8);
    expect(chanukahDayNumber("2026-12-13")).toBeNull();
    expect(chanukahDayNumber("2026-07-01")).toBeNull();
  });
  it("says the decided phrase only when switched on; off (the default) keeps the approved date", () => {
    expect(SETTING_DEFAULTS.phoneSayChanukahDay).toBe(false);
    expect(withCallOpts({ dateYear: "never", chanukahDay: true }, () => spokenDate("2026-12-06"))).toBe("Sunday, December sixth, the second day of Chanukah");
    expect(withCallOpts({ dateYear: "never" }, () => spokenDate("2026-12-06"))).toBe("Sunday, December sixth");
    expect(withCallOpts({ dateYear: "never", chanukahDay: true }, () => spokenDate("2026-12-14"))).toBe("Monday, December fourteenth");
  });
});
