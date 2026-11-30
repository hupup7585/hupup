import { describe, expect, it } from "vitest";
import { bookingLock, calendarDefaults, dayInfo, openNow, SHABBES_EXTRA_MINUTES } from "@/lib/jewish-calendar";

/* Deep check Nov 30 06:00, A33: openNow (is the business open now?) reopened right at the end of Shabbes, without the
 * 2 extra minutes every other reopen uses (bookingLock, the phone's cut-off). Saturday January 16, 2027, Monroe. */
const S = calendarDefaults();
const MIN = 60_000;

describe("A33: openNow reopens with the same 2 extra minutes as bookingLock", () => {
  it("closed 1 minute after Shabbes ends, open at 2 minutes, and agrees with bookingLock", () => {
    const end = dayInfo("2027-01-16", S).reopensAt!;
    expect(end).toBeTruthy();
    const plus1 = new Date(end.getTime() + 1 * MIN);
    const plus2 = new Date(end.getTime() + SHABBES_EXTRA_MINUTES * MIN);
    expect(openNow(plus1, S).open).toBe(false);
    expect(bookingLock(plus1, S).locked).toBe(true);
    expect(openNow(plus2, S).open).toBe(true);
    expect(bookingLock(plus2, S).locked).toBe(false);
  });
  it("the reopen time it reports is the real one (Shabbes end + 2 minutes)", () => {
    const end = dayInfo("2027-01-16", S).reopensAt!;
    const r = openNow(new Date(end.getTime() - 30 * MIN), S);
    expect(r.open).toBe(false);
    expect(r.reopensAt!.getTime()).toBe(end.getTime() + SHABBES_EXTRA_MINUTES * MIN);
    expect(r.reopensAt!.getTime()).toBe(bookingLock(new Date(end.getTime() - 30 * MIN), S).opensAt!.getTime());
  });
});
