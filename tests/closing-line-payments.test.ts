import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Closing line (Abraham, Dec 1, 2026, 11:35-11:46 PM ET; relayed to Payments Dec 2): payments follow the phone's own
 * closing settings. The cut-off is the phone's (phoneClosingMinutes before shkiah = 1 minute before candle lighting),
 * the link opens closingLinkOpenAfterMinutes (1) after the chosen zman (closingLinkZman) and stays open the window (two
 * hours): it ends at exactly the end time the phone says (the zman + 2 hours 1 minute).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { bookingCutoff, calendarDefaults, sunsetOn } from "@/lib/jewish-calendar";
import { getSettings, saveSetting } from "@/lib/settings";
import { cardPayStopsSoon, paymentsClosed } from "@/lib/payments-closed";
import { closingEnd, cutoffMinutesBeforeCandles } from "@/lib/closing-line";

// Friday Jan 15, 2027 (Monroe): candle lighting 4:37 PM; Shabbos ends Saturday Jan 16
const FRI = "2027-01-15";
const candles = () => new Date(sunsetOn(FRI, calendarDefaults()).getTime() - 15 * 60_000);
const rt = new Date(sunsetOn("2027-01-16", calendarDefaults()).getTime() + 72 * 60_000);
const min = (n: number, d: Date) => new Date(d.getTime() + n * 60_000);

describe("payments use the phone's closing line times", () => {
  it("the cut-off is the phone's: open 2 minutes before candle lighting, closed 1 minute before (it was 15)", async () => {
    const st = await getSettings();
    expect(cutoffMinutesBeforeCandles(st as never)).toBe(1);
    const phoneCut = bookingCutoff(min(-1, candles()), st as never, cutoffMinutesBeforeCandles(st as never));
    expect(phoneCut.cut).toBe(true);
    expect(await paymentsClosed(min(-2, candles()))).toBeNull();
    expect((await paymentsClosed(min(-1, candles())))?.reason).toBe("Shabbes");
  });

  it("the link opens 1 minute after Rabbeinu Tam and ends 2 hours 1 minute after: the same end time the phone says", async () => {
    const st = await getSettings();
    const closed = (await paymentsClosed(min(-30, rt)))!;
    expect(closed.reopens!.getTime()).toBe(min(1, rt).getTime());
    expect(closed.until!.getTime()).toBe(min(121, rt).getTime());
    // the phone's end time (src/lib/ivr/flow.ts uses closingEnd with the same window)
    const opensAt = bookingCutoff(min(-30, rt), st as never, cutoffMinutesBeforeCandles(st as never)).opensAt!;
    expect(closingEnd(opensAt, st as never, 120).end.getTime()).toBe(closed.until!.getTime());
    expect(await paymentsClosed(rt)).not.toBeNull();
    expect(await paymentsClosed(min(1, rt))).toBeNull();
  });

  it("Admin: the open-after minutes and the zman choice drive when the pay page opens", async () => {
    await saveSetting("closingLinkOpenAfterMinutes" as never, "5" as never, null, "test");
    expect((await paymentsClosed(min(-30, rt)))!.reopens!.getTime()).toBe(min(5, rt).getTime());
    await saveSetting("closingLinkOpenAfterMinutes" as never, "1" as never, null, "test");
    // tzeis chosen for the link: it opens 1 minute after tzeis (before Rabbeinu Tam)
    await saveSetting("closingLinkZman" as never, "tzeis" as never, null, "test");
    const tz = (await paymentsClosed(min(-60, rt)))!.reopens!;
    expect(tz.getTime()).toBeLessThan(rt.getTime());
    // PA-24 (c): phone_reopen: Rabbeinu Tam + the phone's reopen minutes (2); the end time = open + the window (120)
    await saveSetting("closingLinkZman" as never, "phone_reopen" as never, null, "test");
    const pr = (await paymentsClosed(min(-30, rt)))!;
    expect([pr.reopens!.getTime(), pr.until!.getTime()]).toEqual([min(2, rt).getTime(), min(122, rt).getTime()]);
    const st = await getSettings();
    const opensAt = bookingCutoff(min(-30, rt), st as never, cutoffMinutesBeforeCandles(st as never)).opensAt!;
    expect(closingEnd(opensAt, st as never, 120).end.getTime()).toBe(pr.until!.getTime()); // the spoken end time
    await saveSetting("closingLinkZman" as never, "rabbeinu_tam" as never, null, "test");
  });

  it("Q19's card stop counts back from the phone's cut-off (10 minutes before 4:36 PM)", async () => {
    expect(await cardPayStopsSoon(min(-12, candles()))).toBe(false);
    expect(await cardPayStopsSoon(min(-10, candles()))).toBe(true);
  });

  it("every payment cut-off uses the phone's (none reads phoneCutoffMinutes any more)", () => {
    for (const f of ["src/lib/payments-closed.ts", "src/lib/paid-after-cutoff.ts", "src/lib/stripe-pay-voice.ts", "src/lib/sms.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toContain("phoneCutoffMinutes ??");
      expect(src, f).toContain("cutoffMinutesBeforeCandles");
    }
  });
});
