import { describe, expect, it } from "vitest";
import { addDaysISO, calendarDefaults, sunsetOn } from "@/lib/jewish-calendar";
import { RABBEINU_TAM_MINUTES, rabbeinuTamMinutes, websiteCheckoutWindow } from "@/lib/website-checkout-window";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Long list item 1 / part C (Dec 3, 2026): the Rabbeinu Tam minutes are an Admin number; 72 = today. */
const MIN = 60_000;
describe("Rabbeinu Tam minutes in Admin", () => {
  it("defaults to 72 (today); bad values fall back to 72", () => {
    expect(Number((SETTING_DEFAULTS as Record<string, unknown>).websiteRabbeinuTamMinutes)).toBe(RABBEINU_TAM_MINUTES);
    expect(rabbeinuTamMinutes({})).toBe(72);
    expect(rabbeinuTamMinutes({ websiteRabbeinuTamMinutes: "abc" })).toBe(72);
    expect(rabbeinuTamMinutes({ websiteRabbeinuTamMinutes: "5" })).toBe(72);
    expect(rabbeinuTamMinutes({ websiteRabbeinuTamMinutes: "90" })).toBe(90);
  });
  it("Mutze Shabbos opens at sunset plus the Owner's minutes", () => {
    const sat = addDaysISO("2026-12-11", 1);
    const s = { ...calendarDefaults(), websiteRabbeinuTamMinutes: "90" } as never;
    const open = new Date(sunsetOn(sat, calendarDefaults()).getTime() + 90 * MIN);
    expect(websiteCheckoutWindow(new Date(open.getTime() - MIN), s).closed).toBe(true);
    expect(websiteCheckoutWindow(new Date(open.getTime() + MIN), s).closed).toBe(false);
    expect(websiteCheckoutWindow(new Date(sunsetOn(sat, calendarDefaults()).getTime() + 73 * MIN), calendarDefaults()).closed).toBe(false); // default 72
  });
});
