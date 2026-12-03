import { menuSaysInOrder } from "@/lib/menu-words";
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
  /** Deep audit (item 24, "the order of the item-taken options"): "sizes" = 1 closest sizes, 2 nearest days (today);
      "dates" = the other way round, used only once the item taken line's words say that order */
  takenOrder: "sizes" | "dates";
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
    takenOrder: x.phoneOfferTakenOrder === "dates" ? "dates" : "sizes",
  };
}

/** The Owner's list of balloons (item numbers) that lead to the ocean balls offer; blank = every one (today). */
export function parseOceanItems(raw: unknown): number[] | null {
  const ids = String(raw ?? "").split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? [...new Set(ids)] : null;
}

/** The item taken line's words for the dates-first order (today's pattern), for Abraham to approve. */
export const TAKEN_DATES_FIRST_WORDS = "Sorry, that item is not available on that day. To hear the nearest days for this item, press 1. To hear the closest sizes, press 2.";
/** Which key goes where on the item taken menu: dates first only when chosen and the heard words say it. */
export function takenKeys(o: PhoneOffers, heard: string | null): { sizes: string; dates: string; live: boolean } {
  const live = o.takenOrder === "dates" && heard != null && menuSaysInOrder(heard, ["nearest days for this item, press 1"], "closest sizes, press 2", 2);
  return live ? { sizes: "2", dates: "1", live } : { sizes: "1", dates: "2", live: o.takenOrder === "sizes" };
}

/**
 * PH-17 (Dec 2, 2026): the item taken menu per category, and a days-only menu for items with no other size.
 *  phoneOfferTakenPerCategory: {"category id": "sizes" | "dates" | "days_only"}; blank = every category follows the
 *    order above (today).
 *  phoneOfferTakenDaysOnlySingle: items whose category has no other item get the days-only menu (off = today).
 * A category on "dates" uses its own line (item_not_available_dates_first) and "days_only" its own line
 * (item_not_available_days_only); each waits for Abraham, and until approved the item gets today's menu.
 */
export type TakenChoice = "sizes" | "dates" | "days_only";
export function parseTakenPerCategory(raw: unknown): Record<string, TakenChoice> {
  try {
    const v = JSON.parse(String(raw ?? "").trim() || "{}") as Record<string, unknown>;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => /^\d+$/.test(k) && (x === "sizes" || x === "dates" || x === "days_only"))) as Record<string, TakenChoice>;
  } catch {
    return {};
  }
}
export function checkTakenPerCategory(v: string): string | null {
  try {
    const m = JSON.parse(v.trim() || "{}") as unknown;
    if (!m || typeof m !== "object" || Array.isArray(m)) throw new Error();
    for (const [k, x] of Object.entries(m)) {
      if (!/^\d+$/.test(k)) return `"${k}" is not a category number.`;
      if (x !== "sizes" && x !== "dates" && x !== "days_only") return `Category ${k}: use sizes, dates or days_only.`;
    }
    return null;
  } catch {
    return 'Use {"category number": "sizes"}, with sizes, dates or days_only.';
  }
}

export type TakenPlan = { line: "item_not_available" | "item_not_available_dates_first" | "item_not_available_days_only"; sizes: string | null; dates: string };
/** The line and keys for one item; "waiting" says whether a draft line still waits for Abraham. */
export function takenPlan(
  s: Record<string, unknown>,
  item: { categoryId: number; single: boolean },
  heard: string | null,
  waiting: (key: "item_not_available_dates_first" | "item_not_available_days_only") => boolean,
): TakenPlan {
  const per = parseTakenPerCategory(s.phoneOfferTakenPerCategory)[String(item.categoryId)];
  const single = (s.phoneOfferTakenDaysOnlySingle === true || s.phoneOfferTakenDaysOnlySingle === "true") && item.single;
  const choice: TakenChoice | undefined = per ?? (single ? "days_only" : undefined);
  if (choice === "days_only" && !waiting("item_not_available_days_only")) return { line: "item_not_available_days_only", sizes: null, dates: "1" };
  if (choice === "dates" && !waiting("item_not_available_dates_first")) return { line: "item_not_available_dates_first", sizes: "2", dates: "1" };
  const k = takenKeys(phoneOffers(s), heard); // today's menu (the Owner's order once its words say it)
  return { line: "item_not_available", sizes: k.sizes, dates: k.dates };
}
