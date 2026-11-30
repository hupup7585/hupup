import { describe, expect, it } from "vitest";
import { parseDigitsDate, parseSpokenDate } from "@/lib/ivr/parse";

/* Deep check Nov 30 11:58 B30: A17 fixed the keypad (12/30 entered on Jan 2 is last week: "already passed", not "too far
 * ahead"); a spoken date still said "too far ahead". Both now use the same rule. */
describe("B30: a spoken date just after New Year", () => {
  it("'December thirtieth' and '12/30' on Jan 2, 2027: already passed, like the keypad's 1230", () => {
    expect(parseDigitsDate("1230", "2027-01-02")).toEqual({ ok: false, reason: "past" });
    expect(parseSpokenDate("december thirtieth", "2027-01-02")).toEqual({ ok: false, reason: "past" });
    expect(parseSpokenDate("the 30th of december", "2027-01-02")).toEqual({ ok: false, reason: "past" });
    expect(parseSpokenDate("12/30", "2027-01-02")).toEqual({ ok: false, reason: "past" });
  });
  it("unchanged: a date ahead in the window is booked, and one far ahead is still too far", () => {
    expect(parseSpokenDate("january fifth", "2027-01-02")).toMatchObject({ ok: true, date: "2027-01-05" });
    expect(parseSpokenDate("december thirtieth", "2026-12-20")).toMatchObject({ ok: true, date: "2026-12-30" });
    expect(parseSpokenDate("june tenth", "2027-01-02")).toMatchObject({ ok: false, reason: "too_far" });
  });
});
