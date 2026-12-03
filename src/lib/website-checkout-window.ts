import { closeEarlyMinutes } from "@/lib/decided-alternatives";
import { addDaysISO, bookingLock, erevCandleLighting, isShabbosOrYomTov, localISO, sunsetOn, type CalendarSettings } from "@/lib/jewish-calendar";

/** Rabbeinu Tam: 72 minutes after sunset (Abraham, Nov 28, 2026). */
export const RABBEINU_TAM_MINUTES = 72;

/** Long list item 1 / part C (Dec 3, 2026): the Owner can change the minutes in Admin (websiteRabbeinuTamMinutes); 72 = today. */
export function rabbeinuTamMinutes(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.websiteRabbeinuTamMinutes ?? RABBEINU_TAM_MINUTES));
  return Number.isFinite(n) && n >= 30 && n <= 120 ? n : RABBEINU_TAM_MINUTES;
}

/**
 * The website checkout's Shabbes window (Abraham, Nov 28, 2026, 11:05 PM: "y but only from the shkiah till the rabbanu
 * tam"): no payment from sunset (shkiah) on Friday in Monroe, NY 10950 until Rabbeinu Tam (72 minutes after sunset) on
 * Saturday night. The same for Yom Tov (Hark's reading, to be confirmed by Abraham): from sunset on Erev Yom Tov until
 * Rabbeinu Tam on the last day (a Yom Tov next to Shabbes is one window). Sunset is computed per date for Monroe in
 * Eastern time, from the same calendar the phone uses (verified against hebcal to Dec 2027). Browsing is never blocked;
 * only paying. The phone and the payment links keep their own rule (from 15 minutes before candle lighting).
 */
export function websiteCheckoutWindow(at: Date, s: CalendarSettings): { closed: boolean; reason: "Shabbes" | "Yom Tov" | null; opensAt: Date | null } {
  const iso = localISO(at);
  const endOfRun = (first: string) => {
    let last = first;
    while (isShabbosOrYomTov(addDaysISO(last, 1))) last = addDaysISO(last, 1);
    return new Date(sunsetOn(last, s).getTime() + rabbeinuTamMinutes(s as unknown as Record<string, unknown>) * 60_000);
  };
  const reasonOf = (d: string): "Shabbes" | "Yom Tov" => {
    const r = bookingLock(new Date(sunsetOn(d, s).getTime() - 60 * 60_000), s).reason; // the day itself, mid-afternoon
    return r ?? "Shabbes";
  };
  if (isShabbosOrYomTov(iso)) {
    const opensAt = endOfRun(iso);
    return at < opensAt ? { closed: true, reason: reasonOf(iso), opensAt } : { closed: false, reason: null, opensAt: null };
  }
  if (erevCandleLighting(iso, s)) {
    const shkiah = sunsetOn(iso, s);
    // W26 (decided items, Dec 2, 2026): the Owner can close it some minutes earlier (0 = at shkiah, today)
    const early = closeEarlyMinutes(s as unknown as Record<string, unknown>);
    if (at.getTime() >= shkiah.getTime() - early * 60_000) {
      const next = addDaysISO(iso, 1);
      return { closed: true, reason: reasonOf(next), opensAt: endOfRun(next) };
    }
  }
  return { closed: false, reason: null, opensAt: null };
}
