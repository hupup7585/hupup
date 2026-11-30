import { describe, expect, it } from "vitest";
import { hoursDefaults } from "@/lib/business-hours";
import { defaultHours, lineOpen, loadHours, parseDateOverrides, type LineId } from "@/lib/hours-schedule";

/* Deep check Sun Nov 29, 2026, 3:00 AM.
   T11: a schedule's own dates on the Hours page (e.g. a Chanukah week 9 AM - 10:30 PM) opened the line on Shabbes and
        Yom Tov (website "Open now", key 7 "open", the open-hours greeting). Shabbes and Yom Tov are always closed; the
        Saturday night after Shabbes still uses those dates.
   T14 (= P16 rest): the night after Yom Tov the lines stayed closed all evening (customer service 7:30-10 PM went to
        voicemail). Once Yom Tov is out (no second day or Shabbes after it), the day's evening hours ring. */
const S = hoursDefaults();
const opens = (id: LineId, iso: string, s = S) => lineOpen(loadHours(s), id, new Date(iso), s);

describe("deep check Nov 29 T11: a schedule's own dates never open on Shabbes or Yom Tov", () => {
  const data = defaultHours(S);
  const r = parseDateOverrides("2026-12-04 to 2026-12-13 09:00-22:30\n2027-04-22 09:00-22:30");
  expect(r.error).toBeNull();
  data.lines.office.schedule.overrides = r.list;
  const s = { ...S, hoursSchedules: JSON.stringify(data) };
  it("Shabbes Dec 5, 2026 at noon: closed; that Saturday night after Shabbes: open (the dates' hours)", () => {
    expect(opens("office", "2026-12-05T17:00:00Z", s)).toBe(false);
    expect(opens("office", "2026-12-06T02:00:00Z", s)).toBe(true); // Sat 9 PM ET
    expect(opens("office", "2026-12-07T17:00:00Z", s)).toBe(true); // Monday noon: the dates' hours as before
  });
  it("Pesach I, Thu Apr 22, 2027 at noon: closed", () => {
    expect(opens("office", "2027-04-22T16:00:00Z", s)).toBe(false);
  });
});

describe("deep check Nov 29 T14: the night after Yom Tov", () => {
  it("Abraham, Nov 30, 2026, 12:53 AM ET: 9 PM after Yom Kippur (Mon Oct 11, 2027) and after the 2nd day of Rosh Hashanah (Sun Oct 3) is like Saturday night (closed by default)", () => {
    expect(opens("cs", "2027-10-12T01:00:00Z")).toBe(opens("cs", "2027-10-17T01:00:00Z")); // = Saturday night Oct 16
    expect(opens("cs", "2027-10-04T01:00:00Z")).toBe(false);
  });
  it("still closed during Yom Tov, and between the two days of Rosh Hashanah (Sat night Oct 2, 2027)", () => {
    expect(opens("cs", "2027-10-11T16:00:00Z")).toBe(false); // Yom Kippur noon
    expect(opens("cs", "2027-10-03T01:00:00Z")).toBe(false); // 9 PM between the two days
  });
});
