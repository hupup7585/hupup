import { describe, expect, it } from "vitest";
import { thuSunBlocked } from "@/lib/holiday-rentals";
import { dayInfo } from "@/lib/jewish-calendar";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check Nov 30 06:00 A14: Thursday to Sunday (switch off today) checked only the Thursday: it ran into Chanukah
   (Thu Dec 3, 2026 -> Dec 4-6) and could be picked up on a closed Monday (Yom Kippur, Mon Oct 11, 2027). */
const s = { ...SETTING_DEFAULTS } as never;
const closed = (iso: string) => dayInfo(iso, s).closed;

describe("A14: Thursday to Sunday", () => {
  it("never into Chanukah or Chol Hamoed days after the Thursday", () => {
    expect(thuSunBlocked("2026-12-03", s, closed)).toBe(true);
    expect(thuSunBlocked("2027-12-23", s, closed)).toBe(true);
  });
  it("never with a closed Monday pickup", () => {
    expect(thuSunBlocked("2027-10-07", s, closed)).toBe(true);
  });
  it("a plain week is still allowed", () => {
    expect(thuSunBlocked("2027-01-14", s, closed)).toBe(false);
    expect(thuSunBlocked("2026-12-17", s, closed)).toBe(false);
  });
});
