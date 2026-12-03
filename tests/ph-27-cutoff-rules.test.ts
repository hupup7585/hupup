import { describe, expect, it } from "vitest";
import { cutoffMinutesBeforeCandles, cutoffTimeline, paymentCutoffMinutesBeforeCandles } from "@/lib/closing-line";
import { erevCandleLighting, calendarDefaults } from "@/lib/jewish-calendar";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* PH-27 (Dec 2, 2026): the closing line (16 minutes before shkiah) and the older cut-off (15 minutes before candle
   lighting). One rule (today): payments close with the closing line. Two rules: whichever comes first. */
const base = { ...calendarDefaults(), ...(SETTING_DEFAULTS as Record<string, unknown>) } as never as Record<string, unknown>;
const nyTime = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

describe("PH-27: Shabbos cut-off, one rule or two", () => {
  it("default is one rule: payments close with the closing line", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).cutoffRules).toBe("one");
    expect(paymentCutoffMinutesBeforeCandles(base as never)).toBe(cutoffMinutesBeforeCandles(base as never));
    expect(configDef("cutoffRules")?.choices).toEqual(["one", "both"]);
  });
  it("two rules: payments close at the earlier time (15 before candles, not 1)", () => {
    const st = { ...base, cutoffRules: "both" } as never;
    expect(cutoffMinutesBeforeCandles(st)).toBe(1);
    expect(paymentCutoffMinutesBeforeCandles(st)).toBe(15);
    // a closing line set earlier than the older cut-off wins
    expect(paymentCutoffMinutesBeforeCandles({ ...base, cutoffRules: "both", phoneClosingMinutes: "40" } as never)).toBe(25);
  });
  it("Fri Dec 4, 2026 timeline per option (candle lighting 4:09 PM, as Abraham's calendar shows it)", () => {
    const real = erevCandleLighting("2026-12-04", base as never)!;
    expect(real.getTime()).toBeGreaterThan(Date.parse("2026-12-04T20:55:00Z")); // about 4 PM in Monroe
    const candles = new Date("2026-12-04T21:09:00Z"); // 4:09 PM ET
    const one = cutoffTimeline(candles, base as never)!;
    expect(one.map((r) => nyTime(r.at))).toEqual(["3:58 PM", "4:08 PM", "4:09 PM"]);
    expect(one[1].what).toContain("payments and pay links close");
    const both = cutoffTimeline(candles, { ...base, cutoffRules: "both" } as never)!;
    expect(both.map((r) => nyTime(r.at))).toEqual(["3:44 PM", "3:54 PM", "4:08 PM", "4:09 PM"]);
    expect(both[1].what).toContain("older cut-off");
    // (c) card stop at 14 minutes instead of 10 (a value in Admin)
    const c = cutoffTimeline(candles, { ...base, phoneCardStopMinutes: "14" } as never)!;
    expect(nyTime(c[0].at)).toBe("3:54 PM");
    expect(cutoffTimeline(null, base as never)).toBeNull();
  });
});
