import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hoursDefaults, websiteCsHoursLines, websiteOpeningHoursSpec } from "@/lib/business-hours";
import { footerExtra } from "@/components/site/SiteFooter";

/* Abraham, Dec 3, 2026: "Make the hour should only shows the customer service open hours." The Our Hours card and the
   footer show only the customer service hours (Hours page, Customer service), one row per day group. Display only. */

describe("Our Hours: customer service hours only", () => {
  it("rows in the card's style: Sunday - Thursday with both windows joined by and, then Friday", () => {
    const lines = websiteCsHoursLines();
    expect(lines[0]).toMatch(/^Sunday - Thursday: \d{1,2}:\d{2} (AM|PM) - \d{1,2}:\d{2} (AM|PM) and \d{1,2}:\d{2} (AM|PM) - \d{1,2}:\d{2} (AM|PM)$/);
    expect(lines.find((l) => l.startsWith("Friday: "))).toBeTruthy();
    expect(lines.some((l) => /Monday - Thursday|10:30 AM - 7:00 PM|11:30 AM - 7:00 PM/.test(l))).toBe(false); // the office rows are gone
  });
  it("the home card uses only these rows; the old Customer Service row is gone; heading and 24-hour box kept", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain("hoursShownLines(websiteCsHoursLines(settings)");
    expect(page).not.toContain("data-hours-cs");
    expect(page).not.toContain("websiteHoursLines(");
    expect(page).toContain("w.sections.hoursTitle");
    expect(page).toContain("data-hours-note");
    expect(page).toContain('websiteOpeningHoursSpec(settings, "cs")');
  });
  it("the footer shows the same rows, and never falls back to the old office list", () => {
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain("d.hoursShown(websiteCsHoursLines(st)");
    const base = { footerHoursAreaOn: true, officeHours: { lines: ["Sunday: 11:30 AM - 7:00 PM"], today: "", openNow: false, note: "" }, serviceArea: { main: "Monroe", also: [] } } as never;
    expect(footerExtra({ ...(base as object), hoursShown: undefined } as never)?.hours).toEqual([]);
    expect(footerExtra({ ...(base as object), hoursShown: ["Friday: 10:30 AM - the season's closing time"] } as never)?.hours).toEqual(["Friday: 10:30 AM - the season's closing time"]);
  });
  it("search engines get the customer service hours too (fixed clock times only)", () => {
    const spec = websiteOpeningHoursSpec(hoursDefaults(), "cs");
    expect(spec.length).toBeGreaterThan(0);
    for (const x of spec) expect(x.opens).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe("the exact rows Abraham asked for", () => {
  it("Sunday - Thursday 11:00 AM - 2:00 PM and 7:30 PM - 10:30 PM; Friday 10:30 AM - the season's closing time; Shabbos closed", async () => {
    const { customerServiceLines } = await import("@/lib/hours-schedule");
    const wk = { closed: false, windows: [{ from: "11:00", to: "14:00" }, { from: "19:30", to: "22:30" }] };
    const sch = {
      days: { "0": wk, "1": wk, "2": wk, "3": wk, "4": wk, "5": { closed: false, windows: [{ from: "10:30", to: "season" }] }, "6": { closed: true, windows: [] } },
      chanukah: { same: true, windows: [] },
      cholHamoed: { same: true, windows: [] },
      overrides: [],
    };
    expect(customerServiceLines(sch)).toEqual(["Sunday - Thursday: 11:00 AM - 2:00 PM and 7:30 PM - 10:30 PM", "Friday: 10:30 AM - the season's closing time"]);
  });
});

describe("hours box: each time range stays on one line (audit Dec 3)", () => {
  it("the home page wraps each range in a no-wrap span and keeps the same words", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toMatch(/split\(" and "\)[\s\S]*rangeOnOneLine\(r\) \? "whitespace-nowrap" : undefined\} data-hours-range/);
    const { keepTimesTogether } = await import("@/lib/site-copy");
    const shown = keepTimesTogether("11:00 AM - 2:00 PM and 7:30 PM - 10:30 PM").split(" and ").join(" and ");
    expect(shown.replace(/ /g, " ")).toBe("11:00 AM - 2:00 PM and 7:30 PM - 10:30 PM");
  });
});

describe("hours box: every customer service day closed (audit Dec 3)", () => {
  it("no rows means no list (no empty white box)", async () => {
    const { customerServiceLines } = await import("@/lib/hours-schedule");
    const day = { closed: true, windows: [] };
    const days = Object.fromEntries(["0", "1", "2", "3", "4", "5", "6"].map((d) => [d, day]));
    expect(customerServiceLines({ days } as never)).toEqual([]);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/page.tsx", "utf8")).toMatch(/\.length > 0 \|\| Boolean\(mutzeLineFor[\s\S]{0,200}<ul data-hours-list/);
  });
});

describe("hours box: the season's closing words are editable in Admin (audit Dec 3)", () => {
  it("empty = Abraham's words; his own words replace them", async () => {
    const { customerServiceLines, SEASON_CLOSE_WORDS } = await import("@/lib/hours-schedule");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteSeasonCloseWords).toBe("");
    expect(SEASON_CLOSE_WORDS).toBe("the season's closing time");
    const closed = { closed: true, windows: [] };
    const days: Record<string, unknown> = Object.fromEntries(["0", "1", "2", "3", "4", "6"].map((d) => [d, closed]));
    days["5"] = { closed: false, windows: [{ from: "10:30", to: "season" }] };
    expect(customerServiceLines({ days } as never)).toEqual(["Friday: 10:30 AM - the season's closing time"]);
    expect(customerServiceLines({ days } as never, "  ")).toEqual(["Friday: 10:30 AM - the season's closing time"]);
    expect(customerServiceLines({ days } as never, "candle lighting")).toEqual(["Friday: 10:30 AM - candle lighting"]);
  });
});
