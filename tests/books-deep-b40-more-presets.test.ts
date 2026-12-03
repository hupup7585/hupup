import { describe, expect, it } from "vitest";
import { datePresets, morePresets } from "@/lib/books-reports";

/* Books deep check B-40 (Dec 3, 2026): more date choices after today's five, including the Dec - Feb tax period across
   the new year. */
const at = (today: string, start?: number) => Object.fromEntries(morePresets(today, start).map((p) => [p.key, [p.from, p.to]]));

describe("more date presets", () => {
  it("each preset's dates", () => {
    expect(at("2027-01-13")).toEqual({
      today: ["2027-01-13", "2027-01-13"],
      yesterday: ["2027-01-12", "2027-01-12"],
      "this-week": ["2027-01-10", "2027-01-16"],
      "last-week": ["2027-01-03", "2027-01-09"],
      "last-quarter": ["2026-10-01", "2026-12-31"],
      "tax-period": ["2026-12-01", "2027-02-28"],
      "last-tax-period": ["2026-09-01", "2026-11-30"],
      "this-year": ["2027-01-01", "2027-12-31"],
    });
    expect(morePresets("2027-01-13").find((p) => p.key === "tax-period")?.label).toBe("This NY tax period (Dec 2026 - Feb 2027)");
    expect(at("2027-12-05")["tax-period"]).toEqual(["2027-12-01", "2028-02-29"]);
    expect(at("2027-03-01")["last-tax-period"]).toEqual(["2026-12-01", "2027-02-28"]);
    expect(at("2027-01-13", 7)["last-quarter"]).toEqual(["2026-10-01", "2026-12-31"]);
    expect(datePresets("2027-01-13")).toHaveLength(5);
  });
});
