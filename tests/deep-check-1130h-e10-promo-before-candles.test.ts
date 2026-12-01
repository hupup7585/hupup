import { describe, expect, it } from "vitest";
import { inMarketingHours, nextPromoWindow } from "@/lib/sms";

/* Deep check Nov 30, 2026 21:00 E10 (texts, Shabbos): promotions stopped only at candle lighting. A held promo's
   whole-hour slot can fall seconds before it (Fri Mar 26, 2027: slot 7:00:00 PM, candle lighting about 7:00 PM), and
   Twilio sends its queue at its own pace, so texts reached customers on Shabbos. Promotions now stop at the phone's
   cut-off (15 minutes before candle lighting by default). */
const NY = "+18455550101";
describe("E10 promotions stop at the phone cut-off before candle lighting", () => {
  it("Fri Mar 26, 2027 at 7:00 PM (candle lighting ~7:00 PM) is not a promo slot; 6:00 PM is", () => {
    expect(inMarketingHours(NY, new Date("2027-03-26T23:00:00Z"))).toBe(false); // 7:00 PM EDT
    expect(inMarketingHours(NY, new Date("2027-03-26T22:00:00Z"))).toBe(true); // 6:00 PM EDT
  });
  it("Fri Dec 4, 2026: 4:00 PM (12 minutes before candle lighting 4:12) waits; 3:00 PM goes", () => {
    expect(inMarketingHours(NY, new Date("2026-12-04T21:00:00Z"))).toBe(false);
    expect(inMarketingHours(NY, new Date("2026-12-04T20:00:00Z"))).toBe(true);
  });
  it("a promo held from Friday 6:30 PM on Mar 26, 2027 goes after Shabbos, not at 7:00 PM", () => {
    const next = nextPromoWindow(NY, new Date("2027-03-26T22:30:00Z"))!;
    expect(next.getTime()).toBeGreaterThan(new Date("2027-03-27T23:00:00Z").getTime());
  });
  it("an ordinary weekday afternoon is unchanged", () => {
    expect(inMarketingHours(NY, new Date("2027-03-24T19:00:00Z"))).toBe(true);
  });
});
