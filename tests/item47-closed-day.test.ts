import { describe, expect, it } from "vitest";
import { closedDayHolidayTimes, closedDayOffer, closedDayOfferOn, closedDayTimes } from "@/lib/holiday-rentals";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Item 47 (new plan, Abraham, Dec 2, 2026): the closed-day offer On/Off and its prices (1.5 times; 2 on Chanukah and Chol
   Hamoed) are editable. The second day at half price follows "Thursday to Sunday: times the rental" and the closed-day
   times (already editable). With nothing changed every price is as today (R5). */
const base = { ...SETTING_DEFAULTS } as never as Record<string, unknown>;
const never = () => false;

describe("Item 47: closed day and second day", () => {
  it("starts as today: offered, 1.5 times, 2 on Chanukah and Chol Hamoed", () => {
    expect(closedDayOfferOn(base)).toBe(true);
    expect(closedDayTimes(base)).toBe(1.5);
    expect(closedDayHolidayTimes(base)).toBe(2);
    expect(closedDayHolidayTimes({ closedDayHolidayTimes: "9" })).toBe(2);
  });

  it("turned off: no closed-day offer", () => {
    const today = "2027-03-01";
    const on = closedDayOffer("2027-03-10", today, base as never, never);
    expect(on).toMatchObject({ before: "2027-03-09", after: "2027-03-11" });
    expect(closedDayOffer("2027-03-10", today, { ...base, closedDayOfferOn: "no" } as never, never)).toBeNull();
  });

  it("the holiday times are used where today's rule says 2", () => {
    // find a Chol Hamoed day in Pesach 2027 where the rule gives 2, and check the setting moves it
    let hit: string | null = null;
    for (let d = 1; d <= 30 && !hit; d++) {
      const iso = `2027-04-${String(d).padStart(2, "0")}`;
      if (closedDayOffer(iso, "2027-03-01", { ...base, closeCholHamoed: "no" } as never, never)?.days === 2) hit = iso;
    }
    expect(hit).not.toBeNull();
    expect(closedDayOffer(hit!, "2027-03-01", { ...base, closedDayHolidayTimes: "2.5" } as never, never)?.days).toBe(2.5);
  });
});
