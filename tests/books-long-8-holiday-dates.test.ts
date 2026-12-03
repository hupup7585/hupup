import { describe, expect, it } from "vitest";
import { kinds } from "@/lib/jewish-calendar";
import { lineDate, secondDayDate, secondDayItemLines } from "@/lib/second-day";
import { todayISO } from "@/lib/dates";
import { periodKey } from "@/lib/books-reports";

/* LONG LIST item 8 (Dec 3, 2026): holiday and date math in the books, every 2026-2027 Yom Tov and Chol Hamoed day
   (New York, two days of Yom Tov), the Shabbos rule on a receipt's second-day line, and New York days for entries. */
const YOM_TOV = [
  "2026-04-02", "2026-04-03", "2026-04-08", "2026-04-09", // Pesach 5786
  "2026-05-22", "2026-05-23", // Shavuos
  "2026-09-12", "2026-09-13", // Rosh Hashana 5787
  "2026-09-21", // Yom Kippur
  "2026-09-26", "2026-09-27", "2026-10-03", "2026-10-04", // Sukkos, Shemini Atzeres, Simchas Torah
  "2027-04-22", "2027-04-23", "2027-04-28", "2027-04-29", // Pesach 5787
  "2027-06-11", "2027-06-12", // Shavuos
  "2027-10-02", "2027-10-03", // Rosh Hashana 5788
  "2027-10-11", // Yom Kippur
  "2027-10-16", "2027-10-17", "2027-10-23", "2027-10-24", // Sukkos, Shemini Atzeres, Simchas Torah
];
const CHOL_HAMOED = [
  "2026-04-04", "2026-04-05", "2026-04-06", "2026-04-07",
  "2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02",
  "2027-04-24", "2027-04-25", "2027-04-26", "2027-04-27",
  "2027-10-18", "2027-10-19", "2027-10-20", "2027-10-21", "2027-10-22",
];
const prev = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const item = [{ qty: 1, name: "Castle", unitPriceCents: 20_000, categoryName: "Jumping Balloons" }];
const closedDay = (eventDate: string) => secondDayItemLines(item, { offerNote: "Closed day: one and a half days", offerDiscountCents: -10_000, eventDate });

describe("every 2026-2027 Yom Tov and Chol Hamoed day", () => {
  it.each(YOM_TOV)("%s is Yom Tov, not Chol Hamoed; a second day falling on it shows no date", (iso) => {
    const k = kinds(iso).kinds;
    expect(k.has("yomtov")).toBe(true);
    expect(k.has("cholHamoed")).toBe(false);
    const sd = closedDay(prev(iso))!;
    expect(secondDayDate("Closed day: one and a half days", prev(iso))).toBe(iso);
    expect(sd.secondDay).toBeNull();
    expect(sd.label).toBe("Second day (50% off)");
  });
  it.each(CHOL_HAMOED)("%s is Chol Hamoed (not Yom Tov); its date shows unless it is Shabbos", (iso) => {
    const k = kinds(iso).kinds;
    expect(k.has("cholHamoed")).toBe(true);
    expect(k.has("yomtov")).toBe(false);
    const sd = closedDay(prev(iso))!;
    if (k.has("shabbos")) expect(sd.secondDay).toBeNull();
    else expect(sd.label).toBe(`${lineDate(iso)} – Second day (50% off)`);
  });
  it("every Shabbos of 2026 and 2027 is Shabbos; a weekday that is not a holiday is neither", () => {
    for (let d = new Date("2026-01-03T12:00:00Z"); d.getUTCFullYear() < 2028; d.setUTCDate(d.getUTCDate() + 7)) expect(kinds(d.toISOString().slice(0, 10)).kinds.has("shabbos")).toBe(true);
    const plain = kinds("2027-03-03").kinds;
    expect(plain.has("shabbos") || plain.has("yomtov") || plain.has("cholHamoed")).toBe(false);
  });
});

describe("dates in the books are New York days", () => {
  it("late evening in New York is still that day (UTC is already the next day), across both clock changes", () => {
    expect(todayISO(new Date("2027-01-01T04:30:00Z"))).toBe("2026-12-31"); // 11:30 PM ET, Dec 31
    expect(todayISO(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01"); // midnight ET
    expect(todayISO(new Date("2026-03-09T03:59:00Z"))).toBe("2026-03-08"); // 11:59 PM EDT on the day clocks go forward
    expect(todayISO(new Date("2026-11-02T04:59:00Z"))).toBe("2026-11-01"); // 11:59 PM EST on the day clocks go back
  });
  it("a line's date never moves a day by time zone", () => {
    expect(lineDate("2026-12-31")).toBe("Thu, Dec 31, 2026");
    expect(lineDate("2027-03-14")).toBe("Sun, Mar 14, 2027");
    expect(lineDate("2026-11-01")).toBe("Sun, Nov 1, 2026");
  });
  it("the year and quarter of a date are by its calendar day", () => {
    expect(periodKey("2026-12-31", "year")).toBe("2026");
    expect(periodKey("2027-01-01", "year")).toBe("2027");
    expect(periodKey("2027-03-31", "quarter")).toBe("2027 Q1");
    expect(periodKey("2027-04-01", "quarter")).toBe("2027 Q2");
  });
});
