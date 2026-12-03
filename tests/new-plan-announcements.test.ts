import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { announcementNow, checkAnnouncements, parseAnnouncements } from "@/lib/announcements";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-10 (Website-First p3 A; Dec 3, 2026): an announcement shows on its start date and is gone after its end date. */
const list = "2026-12-20 | 2027-01-02 | Book early for Chanukah parties.\n2027-03-01 | 2027-03-20 | Purim rentals are booking now.";
const at = (iso: string, hour = 17) => new Date(`${iso}T${String(hour).padStart(2, "0")}:00:00Z`);
describe("seasonal announcements", () => {
  it("off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteAnnouncementsOn).toBe(false);
    expect(announcementNow({ siteAnnouncements: list }, at("2026-12-25"))).toBeNull();
  });
  it("shows between its dates only (New York days, both included), with no one touching it", () => {
    const s = { siteAnnouncementsOn: true, siteAnnouncements: list };
    expect(announcementNow(s, at("2026-12-19"))).toBeNull();
    expect(announcementNow(s, at("2026-12-20"))).toBe("Book early for Chanukah parties.");
    expect(announcementNow(s, at("2027-01-02"))).toBe("Book early for Chanukah parties.");
    expect(announcementNow(s, at("2027-01-03", 4))).toBe("Book early for Chanukah parties."); // 11 PM Jan 2 in New York
    expect(announcementNow(s, at("2027-01-03"))).toBeNull();
    expect(announcementNow(s, at("2027-03-05"))).toBe("Purim rentals are booking now.");
  });
  it("checks the list in plain words", () => {
    expect(checkAnnouncements(list)).toBeNull();
    expect(parseAnnouncements(list)).toHaveLength(2);
    expect(checkAnnouncements("2026-12-20 | words")).toMatch(/start date \| end date/);
    expect(checkAnnouncements("12/20 | 1/2 | x")).toMatch(/year-month-day/);
    expect(checkAnnouncements("2027-01-02 | 2026-12-20 | x")).toMatch(/before the start/);
    expect(checkAnnouncements("2026-12-20 | 2027-01-02 | <b>x</b>")).toMatch(/Plain words/);
    expect(checkAnnouncements("2026-12-20 | 2027-01-02 | Now in Middletown")).toMatch(/Middletown/);
  });
  it("the home page shows it, inside the main content, with no second H1", () => {
    const src = readFileSync("src/app/page.tsx", "utf8");
    expect(src).toContain("announcementNow(settings");
    expect(src.match(/<h1/g)).toHaveLength(1);
  });
});

import { afterHoursLine, closuresNow } from "@/lib/announcements";
describe("P1-12 closures (conflict: off = Abraham's decision, no holidays on the website)", () => {
  it("off by default: nothing shows", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteClosuresOn).toBe(false);
    expect(closuresNow({ siteClosures: "2026-12-24 | 2026-12-25 | Closed" }, at("2026-12-24"))).toEqual([]);
    expect(afterHoursLine({ siteAfterHoursLine: "Leave a message" })).toBeNull();
  });
  it("on: a closure shows only between its dates; the after-hours line shows", () => {
    const s = { siteClosuresOn: true, siteClosures: "2026-12-24 | 2026-12-25 | Closed Thursday and Friday", siteAfterHoursLine: "After hours, leave a message and we will call back." };
    expect(closuresNow(s, at("2026-12-23"))).toEqual([]);
    expect(closuresNow(s, at("2026-12-25"))).toEqual(["Closed Thursday and Friday"]);
    expect(closuresNow(s, at("2026-12-26"))).toEqual([]);
    expect(afterHoursLine(s)).toMatch(/After hours/);
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("closuresNow(settings");
  });
});
