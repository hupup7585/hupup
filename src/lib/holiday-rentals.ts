import { kinds } from "@/lib/jewish-calendar";
import { addDays } from "@/lib/dates";
import { friMutzeDateList } from "@/lib/y-options";

/**
 * Chanukah and Chol Hamoed rentals (Abraham, Nov 18, 2026, approved; the same rules for both):
 *  - one price per booking day, picked up the next morning;
 *  - a Friday rental is one full day, picked up 1 hour after Shabbes ends (not held until Sunday), so the same item
 *    can go to a Mutze Shabbes customer;
 *  - no promos, discounts or offers those weeks;
 *  - Mutze Shabbes bookings (delivery about two hours after Shabbes, pickup Sunday 9:00 AM; Friday + Mutze Shabbes
 *    = 1 and a half days) come once Abraham approves their phone lines.
 * Every number and switch is an Admin setting.
 */
export type HolidaySettings = {
  holidayPerDayChanukah?: boolean | string;
  holidayPerDayCholHamoed?: boolean | string;
  holidayNoPromos?: boolean | string;
  holidayPickupAfterShabbesMin?: string | number;
  holidayMutzeDeliveryAfterMin?: string | number;
  holidaySundayPickup?: string;
  holidayFridayMutzeDays?: string | number;
  holidayMutzeAloneDays?: string | number;
};
const on = (v: unknown, d = true) => (v === undefined || v === null || v === "" ? d : v === true || v === "true");

/** "chanukah" / "cholHamoed" when the day is in one of those weeks, else null. */
export function holidayWeek(iso: string): "chanukah" | "cholHamoed" | null {
  const k = kinds(iso).kinds;
  if (k.has("chanukah")) return "chanukah";
  if (k.has("cholHamoed")) return "cholHamoed";
  return null;
}

/** Per-day pricing is on for this day's holiday week. */
export function perDayRules(iso: string, s: HolidaySettings): boolean {
  const w = holidayWeek(iso);
  return w === "chanukah" ? on(s.holidayPerDayChanukah) : w === "cholHamoed" ? on(s.holidayPerDayCholHamoed) : false;
}

/** No promos, discounts or offers for a booking on this day. */
export function noPromosOn(iso: string, s: HolidaySettings): boolean {
  return Boolean(holidayWeek(iso)) && on(s.holidayNoPromos);
}

/**
 * Deep check Nov 30 06:00 A14: Thursday to Sunday (picked up Monday) is never offered when any day from the Thursday to
 * the Sunday is in a Chanukah or Chol Hamoed week ("no offers" those weeks, plan sections 5-6; Thu Dec 3, 2026 runs into
 * Chanukah Dec 4-6), nor when the Monday pickup is a closed day (Yom Kippur Mon Oct 11, 2027). Only the Thursday was
 * checked before.
 */
export function thuSunBlocked(thursday: string, s: HolidaySettings & Record<string, unknown>, closed: (iso: string) => boolean): boolean {
  for (let i = 0; i < 4; i++) if (noPromosOn(addDays(thursday, i), s)) return true;
  return closed(addDays(thursday, 4));
}

const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/**
 * A Friday rental during Chanukah or Chol Hamoed is picked up Saturday night (1 hour after Shabbes ends), when the
 * Saturday is a plain Shabbes (not also Yom Tov). Returns that Saturday, or null (the usual rule applies).
 */
export function holidayFridayPickup(eventDate: string, s: HolidaySettings): string | null {
  if (weekday(eventDate) !== 5 || !perDayRules(eventDate, s)) return null;
  const sat = addDays(eventDate, 1);
  return kinds(sat).kinds.has("yomtov") ? null : sat;
}

/** Minutes after Shabbes for the pickup: 0 to 300, exactly what the Offers page allows (Hark's review H4: 0 used to become 60). */
export const pickupAfterShabbesMin = (s: HolidaySettings) => {
  const n = Math.round(Number(s.holidayPickupAfterShabbesMin ?? 60));
  return Number.isFinite(n) && n >= 0 && n <= 300 ? n : 60;
};

/** Friday plus Mutze Shabbes is offered on this date (box 150): a Friday in a Chol Hamoed week with per-day pricing
 *  on, before a plain Shabbes. Never in Chanukah (decision 38, Abraham, Nov 29, 2026, 3:18 PM: the phone does not offer
 *  extra days during Chanukah; a Friday to Sunday the customer picks is two full days, chanukahFriSun). */
export function friMutzeOffered(iso: string, s: HolidaySettings): boolean {
  // Payments decision Y15: the Owner's list of Fridays (blank = the rule below, today): only those Fridays, each before
  // a plain Shabbos (not also Yom Tov)
  const list = friMutzeDateList(s as Record<string, unknown>);
  if (list.length) return list.includes(iso) && weekday(iso) === 5 && !kinds(addDays(iso, 1)).kinds.has("yomtov");
  return Boolean(holidayFridayPickup(iso, s)) && holidayWeek(iso) !== "chanukah";
}

/**
 * Decision 38 (Abraham, Nov 29, 2026, 3:18 PM): a Chanukah Friday kept until Sunday (the customer chose those dates;
 * the phone never offers it) is two full days, like the other Chanukah closed days: a $165 item is $330. Phone,
 * website and staff booking all price it through offers.ts.
 */
export function chanukahFriSun(o: { eventDate: string; pickupDate: string }, s: HolidaySettings): boolean {
  return holidayWeek(o.eventDate) === "chanukah" && Boolean(holidayFridayPickup(o.eventDate, s)) && o.pickupDate === friMutzePickup(o.eventDate);
}

/** Friday plus Mutze Shabbes: picked up Sunday (9:00 AM). */
export const friMutzePickup = (friday: string) => addDays(friday, 2);

/** Days charged for Friday plus Mutze Shabbes (Admin setting, 1 and a half to start). */
export function friMutzeDays(s: HolidaySettings): number {
  const x = Number(s.holidayFridayMutzeDays);
  return x >= 1 && x <= 3 ? x : 1.5;
}

/** A booking that is Friday plus Mutze Shabbes: delivered on a holiday Friday and picked up that Sunday. */
export function isFriMutze(o: { eventDate: string; pickupDate: string }, s: HolidaySettings): boolean {
  return friMutzeOffered(o.eventDate, s) && o.pickupDate === friMutzePickup(o.eventDate);
}

/** Q26 (Abraham, Dec 2, 2026, 12:07 AM): the closed-day price, times each item's day price (Admin, 1.5 to start). */
/** Item 47 (Abraham, Dec 2, 2026): the closed-day offer is On (as today) unless the Owner turned it off. */
export const closedDayOfferOn = (s: object) => String((s as { closedDayOfferOn?: unknown }).closedDayOfferOn ?? "yes") !== "no";
/** Item 47: on Chanukah and Chol Hamoed a closed day kept from the day before costs this many day prices (2 to start, 1 to 3). */
export function closedDayHolidayTimes(s: object): number {
  const x = Number((s as { closedDayHolidayTimes?: unknown }).closedDayHolidayTimes ?? 2);
  return Number.isFinite(x) && x >= 1 && x <= 3 ? x : 2;
}
export function closedDayTimes(s: object): number {
  const x = Number((s as { closedDayPriceTimes?: unknown }).closedDayPriceTimes ?? 1.5);
  return Number.isFinite(x) && x >= 1 && x <= 3 ? x : 1.5;
}

/**
 * A closed day (Abraham, Nov 20, 2026): "You can get it the day before ... and keep it until {the day after}, at
 * 9:00 AM". Offered only when the day before and the day after are both open (and the day before is not past).
 * Price: 1.5 times the rental; Chanukah and Chol Hamoed: 2 full day prices; a Friday with Mutze Shabbes: the Friday
 * plus Mutze Shabbes days (box 149's rule; that booking is priced by it, so days = null here).
 */
export function closedDayOffer(
  closed: string,
  today: string,
  s: HolidaySettings & Record<string, unknown>,
  isClosed: (iso: string) => boolean,
): { before: string; after: string; days: number; spanDays: number | null } | null {
  if (!closedDayOfferOn(s)) return null; // item 47: the Owner turned the closed-day offer off
  const before = addDays(closed, -1);
  const after = addDays(closed, 1);
  if (before < today || isClosed(before) || isClosed(after)) return null;
  // Decision 38: never offered for a Shabbes in Chanukah (the Friday to Sunday the customer picks is two full days)
  if (chanukahFriSun({ eventDate: before, pickupDate: after }, s)) return null;
  if (friMutzeOffered(before, s) && after === friMutzePickup(before)) return { before, after, days: friMutzeDays(s), spanDays: null };
  const days = perDayRules(before, s) || perDayRules(after, s) ? closedDayHolidayTimes(s) : closedDayTimes(s);
  return { before, after, days, spanDays: days };
}
