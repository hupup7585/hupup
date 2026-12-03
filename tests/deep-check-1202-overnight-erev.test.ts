import { describe, expect, it } from "vitest";
import { lineRingsNow } from "@/lib/ivr/routing";

/* Deep check Dec 2, 2026, item 8 (M): an overnight after-hours window (8 PM to 2 AM) on Friday: the Friday cut replaced
   its 2 AM end, so it became "8 PM to 3 PM" and rang staff from midnight right through Friday morning while the office
   was closed. Fri Dec 4, 2026, candle lighting 4:12 PM ET; Thursday Dec 3 has no candle lighting. */
const candles = new Date("2026-12-04T21:12:00Z");
const fri = { officeOpen: false, shabbosOrYomTov: false, candleLighting: candles };
const thu = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
const atFri = (hm: string) => new Date(`2026-12-04T${hm}:00-05:00`);
const atThu = (hm: string) => new Date(`2026-12-03T${hm}:00-05:00`);
const s = { ringAfterHours4: true, ringAfterFrom4: "20:00", ringAfterTo4: "02:00", ringErevTo4: "15:00", ringErevBefore4: "0" };

describe("deep check Dec 2 item 8: overnight window on Friday", () => {
  it("Friday 10:00 AM: does not ring (it did)", () => expect(lineRingsNow("4", atFri("10:00"), s, fri)).toBe(false));
  it("Friday 1:00 AM (Thursday night's window): rings", () => expect(lineRingsNow("4", atFri("01:00"), s, fri)).toBe(true));
  it("Thursday 11:00 PM: rings", () => expect(lineRingsNow("4", atThu("23:00"), s, thu)).toBe(true));
  it("Thursday 3:00 AM: does not ring", () => expect(lineRingsNow("4", atThu("03:00"), s, thu)).toBe(false));
  it("Friday 8:30 PM (after candle lighting): does not ring", () => expect(lineRingsNow("4", atFri("20:30"), s, fri)).toBe(false));
  it("an evening window that starts after the Friday cut (6 PM to 10 PM, cut 3 PM): nothing rings Friday morning", () => {
    const e = { ringAfterHours4: true, ringAfterFrom4: "18:00", ringAfterTo4: "22:00", ringErevTo4: "15:00", ringErevBefore4: "0" };
    expect(lineRingsNow("4", atFri("10:00"), e, fri)).toBe(false);
    expect(lineRingsNow("4", atThu("19:00"), e, thu)).toBe(true);
  });
});
