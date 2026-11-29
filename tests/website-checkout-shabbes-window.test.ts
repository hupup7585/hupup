import { describe, expect, it, vi } from "vitest";

/* Abraham, Nov 28, 2026, 11:05 PM: the website checkout takes no payment from shkiah (sunset) on Friday in Monroe until
   Rabbeinu Tam (72 minutes after sunset) on Saturday night; Yom Tov the same (Hark's reading). In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addDaysISO, bookingCutoff, calendarDefaults, erevCandleLighting, isShabbosOrYomTov, sunsetOn } from "@/lib/jewish-calendar";
import { RABBEINU_TAM_MINUTES, websiteCheckoutWindow } from "@/lib/website-checkout-window";
import { PAYMENTS_CLOSED_PLACEHOLDER, paymentsClosedLine } from "@/lib/payments-closed";

const s = calendarDefaults();
const MIN = 60_000;
const at = (d: Date, minutes: number) => new Date(d.getTime() + minutes * MIN);
const win = (d: Date) => websiteCheckoutWindow(d, s).closed;
const et = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

describe("website checkout: shkiah to Rabbeinu Tam", () => {
  for (const [name, fri] of [
    ["standard time (December)", "2026-12-11"],
    ["daylight saving time (June)", "2027-06-04"],
  ] as const) {
    it(`${name}: Friday 1 minute before shkiah open, 1 minute after closed; Saturday 1 minute before Rabbeinu Tam closed, 1 minute after open`, () => {
      const sat = addDaysISO(fri, 1);
      expect([isShabbosOrYomTov(fri), isShabbosOrYomTov(sat), isShabbosOrYomTov(addDaysISO(sat, 1))]).toEqual([false, true, false]);
      const shkiah = sunsetOn(fri, s);
      expect(win(at(shkiah, -1))).toBe(false);
      expect(win(at(shkiah, 1))).toBe(true);
      expect(win(at(sunsetOn(sat, s), -300))).toBe(true); // Shabbes afternoon
      const rt = at(sunsetOn(sat, s), RABBEINU_TAM_MINUTES);
      expect(win(at(rt, -1))).toBe(true);
      expect(win(at(rt, 1))).toBe(false);
      expect(websiteCheckoutWindow(at(shkiah, 1), s)).toMatchObject({ reason: "Shabbes", opensAt: rt });
      // the shkiah is the same sunset candle lighting is counted from (15 minutes before), in Eastern time
      expect(erevCandleLighting(fri, s)!.getTime()).toBe(shkiah.getTime() - 15 * MIN);
      expect(et(shkiah)).toMatch(name.startsWith("standard") ? /EST$/ : /EDT$/);
    });
  }
  it("Yom Tov (Shavuot 2027, Friday and Shabbes): from shkiah on Erev Yom Tov through both days until Rabbeinu Tam", () => {
    const erev = "2027-06-10";
    expect([isShabbosOrYomTov(erev), isShabbosOrYomTov("2027-06-11"), isShabbosOrYomTov("2027-06-12"), isShabbosOrYomTov("2027-06-13")]).toEqual([false, true, true, false]);
    const shkiah = sunsetOn(erev, s);
    expect(win(at(shkiah, -1))).toBe(false);
    expect(win(at(shkiah, 1))).toBe(true);
    expect(websiteCheckoutWindow(at(shkiah, 1), s).reason).toBe("Yom Tov");
    // between the two days (Friday night) it stays closed
    expect(win(at(sunsetOn("2027-06-11", s), RABBEINU_TAM_MINUTES + 30))).toBe(true);
    const rt = at(sunsetOn("2027-06-12", s), RABBEINU_TAM_MINUTES);
    expect(win(at(rt, -1))).toBe(true);
    expect(win(at(rt, 1))).toBe(false);
  });
  it("a normal weekday: open morning, afternoon and night", () => {
    const wed = "2027-01-13";
    expect(isShabbosOrYomTov(wed) || erevCandleLighting(wed, s) !== null).toBe(false);
    for (const m of [-600, -1, 1, 300]) expect(win(at(sunsetOn(wed, s), m))).toBe(false);
  });
  it("never opens payment where the payment link rule is closed; inside the link rule everywhere to Dec 2027", () => {
    let checked = 0;
    for (let d = "2026-11-27"; d <= "2027-12-31"; d = addDaysISO(d, 1)) {
      if (!(erevCandleLighting(d, s) || isShabbosOrYomTov(d))) continue;
      const base = sunsetOn(d, s);
      for (let m = -120; m <= 180; m += 1) {
        const t = at(base, m);
        if (win(t)) {
          expect(bookingCutoff(t, s, 15).cut, `${d} ${m}`).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
  it("the pay page and Agree and pay show the existing closed notice in the window (no new wording)", async () => {
    const shkiah = sunsetOn("2026-12-11", s);
    expect(await paymentsClosedLine(at(shkiah, 1))).toBe(PAYMENTS_CLOSED_PLACEHOLDER);
    expect(await paymentsClosedLine(at(sunsetOn("2026-12-12", s), RABBEINU_TAM_MINUTES - 1))).toBe(PAYMENTS_CLOSED_PLACEHOLDER);
    expect(await paymentsClosedLine(at(sunsetOn("2026-12-12", s), RABBEINU_TAM_MINUTES + 3))).toBeNull(); // after Rabbeinu Tam (and the phone's 2 extra minutes)
    expect(await paymentsClosedLine(at(sunsetOn("2027-01-13", s), 0))).toBeNull();
  });
});
