import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { extraLineLabel, secondDayItemLines } from "@/lib/second-day";
import { friMutzeDaysRefused, mutzeLabelShown } from "@/lib/pa-options";
import { paidSummary } from "@/lib/paid-summary";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Pricing audit PA-26, PA-27 and PA-29 (Dec 3, 2026): receipt and paid page labels, each an Owner choice that starts
 * at today's words. New words are drafts until Abraham approves them. */
const item = [{ qty: 1, name: "Castle", unitPriceCents: 20000, categoryName: "Jumping Balloons" }];
const friMutze = { offerNote: "Friday and Mutze Shabbos: one and a half days", offerDiscountCents: -10000, eventDate: "2026-12-11" }; // Chanukah Friday
const thuSun = { offerNote: "Thursday to Sunday: 1.5 times the rental", offerDiscountCents: -10000, eventDate: "2027-07-15" };

describe("PA-26: the date on the second-day line", () => {
  it("today: Thursday to Sunday shows the Sunday; a Shabbos second day shows no date", () => {
    expect(SETTING_DEFAULTS.secondDayLineDate).toBe("today");
    expect(secondDayItemLines(item, thuSun, true, {})!.label).toBe("Sun, Jul 18, 2027 – Second day (50% off)");
    expect(secondDayItemLines(item, friMutze, true, {})!.label).toBe("Second day (50% off)");
  });
  it("fridayDate / mutzeShabbosSaturday: the Friday or the Saturday on a Friday plus Mutze Shabbos booking", () => {
    expect(secondDayItemLines(item, friMutze, true, { secondDayLineDate: "fridayDate" })!.label).toBe("Fri, Dec 11, 2026 – Second day (50% off)");
    expect(secondDayItemLines(item, friMutze, true, { secondDayLineDate: "mutzeShabbosSaturday" })!.label).toBe("Sat, Dec 12, 2026 – Second day (50% off)");
    expect(secondDayItemLines(item, thuSun, true, { secondDayLineDate: "fridayDate" })!.label).toBe("Sun, Jul 18, 2027 – Second day (50% off)"); // other bookings as today
  });
  it("labelOnly: no date on any second-day line; the amounts never change", () => {
    const r = secondDayItemLines(item, thuSun, true, { secondDayLineDate: "labelOnly" })!;
    expect(r.label).toBe("Second day (50% off)");
    expect(r.secondDay).toBeNull();
    expect(r.lines).toEqual(secondDayItemLines(item, thuSun, true, {})!.lines);
  });
});

describe("PA-27: Friday plus Mutze Shabbos words when not one and a half days", () => {
  const note = "Friday and Mutze Shabbos: one and a half days";
  it("fixed (today): the label stays at any days", () => {
    expect(extraLineLabel(note, { holidayFridayMutzeDays: "2" })).toBe("Second day (50% off)");
    expect(extraLineLabel(note, { holidayFridayMutzeDays: "1.5", friMutzeFactorWords: "fromFactor" })).toBe("Second day (50% off)");
  });
  it("fromFactor: draft words with the days; noDayCount: no day count", () => {
    expect(extraLineLabel(note, { holidayFridayMutzeDays: "2", friMutzeFactorWords: "fromFactor" })).toBe("Friday and Mutze Shabbos: two days");
    expect(extraLineLabel(note, { holidayFridayMutzeDays: "3", friMutzeFactorWords: "noDayCount" })).toBe("Friday and Mutze Shabbos");
    expect(extraLineLabel("Closed day: 2 days", { holidayFridayMutzeDays: "2", friMutzeFactorWords: "fromFactor" })).toBe("Closed day: 2 days");
  });
  it("refuseNon1.5: the Offers page refuses any other number", () => {
    expect(friMutzeDaysRefused("2", {})).toBe(false);
    expect(friMutzeDaysRefused("2", { friMutzeFactorWords: "refuseNon1.5" })).toBe(true);
    expect(friMutzeDaysRefused("1.5", { friMutzeFactorWords: "refuseNon1.5" })).toBe(false);
    expect(readFileSync("src/app/admin/(app)/offers/actions.ts", "utf8")).toContain("friMutzeDaysRefused(after.holidayFridayMutzeDays, cur)");
  });
});

describe("PA-29: the Mutze Shabbos delivery label", () => {
  const label = "Mutze Shabbos, delivery from 8:10 PM";
  it("today: as saved", () => {
    expect(mutzeLabelShown(label, {})).toBe(label);
    expect(mutzeLabelShown("9:00 AM to 1:00 PM", { mutzeDeliveryLabel: "spokenPattern" })).toBe("9:00 AM to 1:00 PM");
  });
  it("draftB uses the draft words; spokenPattern follows the phone line", () => {
    expect(mutzeLabelShown(label, { mutzeDeliveryLabel: "draftB" })).toBe("Mutze Shabbos delivery: from 8:10 PM");
    expect(mutzeLabelShown(label, { mutzeDeliveryLabel: "draftB", mutzeDeliveryLabelDraft: "Mutze Shabbos at {time}" })).toBe("Mutze Shabbos at 8:10 PM");
    expect(mutzeLabelShown(label, { mutzeDeliveryLabel: "spokenPattern" })).toBe("Mutze Shabbos, starting at 8:10 PM");
  });
  it("the paid page, texts and emails use it", () => {
    const day = { order: { id: 1, status: "CONFIRMED", eventDate: "2027-07-17", pickupDate: "2027-07-18", deliveryTime: label, deliveryAddress: null, paidCents: 100, totalCents: 100, subtotalCents: 100 }, items: [] } as never;
    expect(paidSummary("1001", [day], {}).days[0].deliveryTime).toBe(label);
    expect(paidSummary("1001", [day], { mutzeDeliveryLabel: "spokenPattern" }).days[0].deliveryTime).toBe("Mutze Shabbos, starting at 8:10 PM");
  });
});
