import { describe, expect, it } from "vitest";
import { lineRingsNow } from "@/lib/ivr/routing";

/* Deep check Nov 30, 2026 21:00 E12 (ring lists): on Friday / Erev Yom Tov a line with after-hours ringing and no
   Friday time set ignored its own end time: set 08:00-13:00, it still rang staff at 2:00 PM on Fri Dec 4, 2026
   (candle lighting 4:12 PM). With no Friday time the line's own end applies; a Friday time still replaces it. */
const candles = new Date("2026-12-04T21:12:00Z"); // Fri Dec 4, 2026, 4:12 PM ET
const cal = { officeOpen: false, shabbosOrYomTov: false, candleLighting: candles };
const at = (hm: string) => new Date(`2026-12-04T${hm}:00-05:00`);

describe("E12 Friday after-hours end", () => {
  it("no Friday time: the line's own 13:00 end applies on Friday", () => {
    const s = { ringAfterHours4: true, ringAfterFrom4: "08:00", ringAfterTo4: "13:00" };
    expect(lineRingsNow("4", at("12:30"), s, cal)).toBe(true);
    expect(lineRingsNow("4", at("14:00"), s, cal)).toBe(false);
  });
  it("no Friday time and a late end: stops the set minutes before candle lighting, as before", () => {
    const s = { ringAfterHours4: true, ringAfterFrom4: "08:00", ringAfterTo4: "22:00", ringErevBefore4: "30" };
    expect(lineRingsNow("4", at("15:30"), s, cal)).toBe(true);
    expect(lineRingsNow("4", at("15:45"), s, cal)).toBe(false);
  });
  it("a Friday time still replaces the weekday end", () => {
    const s = { ringAfterHours6: true, ringAfterFrom6: "08:00", ringAfterTo6: "13:00", ringErevTo6: "15:00", ringErevBefore6: "0" };
    expect(lineRingsNow("6", at("14:30"), s, cal)).toBe(true);
    expect(lineRingsNow("6", at("15:05"), s, cal)).toBe(false);
  });
  it("a Thursday is unchanged", () => {
    const s = { ringAfterHours4: true, ringAfterFrom4: "08:00", ringAfterTo4: "13:00" };
    const thu = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
    expect(lineRingsNow("4", new Date("2026-12-03T14:00:00-05:00"), s, thu)).toBe(false);
  });
});
