import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkPageSchedule, pageShownNow } from "@/lib/page-schedule";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-15 (Website-First p5 3.3; Dec 3, 2026): publish and unpublish dates for the Owner's pages. */
const at = (d: string) => new Date(`${d}T17:00:00Z`); // midday in New York
const s = { sitePageScheduleOn: true, sitePageSchedule: "chanukah | 2026-12-10 | 2027-01-02\nsummer | 2027-06-01 | -" };

describe("page dates", () => {
  it("off by default: every page that is on shows", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).sitePageScheduleOn).toBe(false);
    expect(pageShownNow({ sitePageSchedule: s.sitePageSchedule }, "chanukah", at("2026-12-03"))).toBe(true);
  });
  it("a page set to publish tomorrow is hidden today and shown tomorrow; it goes away after its end date", () => {
    expect(pageShownNow(s, "chanukah", at("2026-12-09"))).toBe(false);
    expect(pageShownNow(s, "chanukah", at("2026-12-10"))).toBe(true);
    expect(pageShownNow(s, "chanukah", at("2027-01-02"))).toBe(true);
    expect(pageShownNow(s, "chanukah", at("2027-01-03"))).toBe(false);
    expect(pageShownNow(s, "summer", at("2030-01-01"))).toBe(true);
    expect(pageShownNow(s, "about", at("2026-12-01"))).toBe(true);
  });
  it("checks the lines in plain words", () => {
    expect(checkPageSchedule(s.sitePageSchedule)).toBeNull();
    expect(checkPageSchedule("chanukah | 12/10 | -")).toMatch(/year-month-day/);
    expect(checkPageSchedule("chanukah | 2027-01-02 | 2026-12-10")).toMatch(/before the start/);
    expect(checkPageSchedule("a | 2026-12-10 | -\na | 2026-12-11 | -")).toMatch(/twice/);
  });
  it("the page, the menu and the sitemap all follow the dates", () => {
    for (const f of ["src/app/p/[slug]/page.tsx", "src/app/sitemap.ts", "src/lib/site-content.ts"]) expect(readFileSync(f, "utf8")).toContain("pageShownNow(");
  });
});
