import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PART_CATEGORIES, linesUsing } from "@/lib/changing-parts";
import { allSlots } from "@/lib/recording-slots";

/* New plan 3H (Abraham, Dec 2, 2026): a Changing parts page, one row per category, with its rule, its recording
   groups and missing count, and every line that uses it. */
describe("Changing parts", () => {
  it("has the plan's 16 categories, each with a rule", () => {
    expect(PART_CATEGORIES).toHaveLength(16);
    for (const c of PART_CATEGORIES) expect(c.rule.length).toBeGreaterThan(20);
    expect(PART_CATEGORIES.map((c) => c.name)).toEqual(expect.arrayContaining(["Numbers", "Money", "Dates", "Times", "Addresses", "Rental types for box 56", "Voice for missing pieces"]));
  });
  it("each recorded category finds its recording groups", () => {
    const groups = [...new Set(allSlots([], {}, []).map((s) => s.group))];
    for (const name of ["Numbers", "Dates", "Rental types for box 56", "Letters and keypad symbols"]) {
      const c = PART_CATEGORIES.find((x) => x.name === name)!;
      expect(groups.some((g) => c.groups.test(g)), name).toBe(true);
    }
  });
  it("lists the lines that use a part (prices are in many lines)", () => {
    expect(linesUsing(["price"]).length).toBeGreaterThan(20);
    expect(linesUsing([])).toEqual([]);
  });
  it("the page is Owner only, filed under Phone screens, and linked from it", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/changing-parts/page.tsx", "utf8");
    expect(page).toContain("await requireOwner()");
    expect(page).toContain("data-part-missing");
    expect(readFileSync("src/lib/permissions.ts", "utf8")).toContain('["/admin/phone/screens/changing-parts", "/admin/phone/screens"]');
    expect(readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8")).toContain('href="/admin/phone/screens/changing-parts"');
  });
});
