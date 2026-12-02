/**
 * New plan 9C item 24 (Abraham, Dec 2, 2026): the offers the phone makes during a call, set on Admin > Phone > Offers
 * During the Call (Owner only; saved in the settings history; Undo on the page). Every default is today's behavior.
 * The prices stay with the price rules (second day: half a day more, the full day on Chanukah and Chol Hamoed; the
 * third laser set: the half-price switch), and the add-on packs' "only with a maze" rule stays in Catalog.
 */
export const OFFER_SWITCHES = [
  ["phoneOfferSecondDayOn", "Second Day (Key 2 After the Price)", "After an item's price, the caller may keep it one more day when the next day is open and the item is free."],
  ["phoneOfferLaserSetOn", "Another Laser Set (Key 9)", "After a laser set is added, the caller is offered another set of the same size (or the other size when it is gone)."],
  ["phoneOfferSecondOneOn", "A Second Paddle Boat (Key 1)", "After the first paddle boat is added, the caller is offered a second one while another is free that date."],
  ["phoneOfferOceanOn", "Ocean Balls After a Jumping Balloon (Key 9)", "After a jumping balloon is added, the caller is offered ocean balls while a set is free that date."],
] as const;
export type OfferSwitch = (typeof OFFER_SWITCHES)[number][0];

export const LASER_SETS_MIN = 1;
export const LASER_SETS_MAX = 3; // the recorded lines go up to the third set
export const NEAREST_MIN = 1;
export const NEAREST_MAX = 365;

const on = (v: unknown) => !(v === false || v === "false");
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};

export type PhoneOffers = {
  secondDay: boolean;
  laserSet: boolean;
  secondOne: boolean;
  ocean: boolean;
  /** "once": only after the first jumping balloon of the call (today); "every": after each one */
  oceanRepeat: "once" | "every";
  laserMaxSets: number;
  nearestBefore: number;
  nearestAfter: number;
  /** Deep audit (item 24, "which items trigger which add-on"): the jumping balloons that lead to the ocean balls
      offer; null = every jumping balloon (today) */
  oceanItems: number[] | null;
};

export function phoneOffers(s: Record<string, unknown> | undefined): PhoneOffers {
  const x = s ?? {};
  return {
    secondDay: on(x.phoneOfferSecondDayOn),
    laserSet: on(x.phoneOfferLaserSetOn),
    secondOne: on(x.phoneOfferSecondOneOn),
    ocean: on(x.phoneOfferOceanOn),
    oceanRepeat: x.phoneOfferOceanRepeat === "every" ? "every" : "once",
    laserMaxSets: int(x.phoneOfferLaserMaxSets, 3, LASER_SETS_MIN, LASER_SETS_MAX),
    nearestBefore: int(x.phoneOfferNearestBefore, 60, NEAREST_MIN, NEAREST_MAX),
    nearestAfter: int(x.phoneOfferNearestAfter, 90, NEAREST_MIN, NEAREST_MAX),
    oceanItems: parseOceanItems(x.phoneOfferOceanItems),
  };
}

/** The Owner's list of balloons (item numbers) that lead to the ocean balls offer; blank = every one (today). */
export function parseOceanItems(raw: unknown): number[] | null {
  const ids = String(raw ?? "").split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? [...new Set(ids)] : null;
}
