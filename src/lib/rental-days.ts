/**
 * Whole rental days (Abraham, Nov 8, 2026): no start or end times. Delivery is between 9:00 AM and 12:00 PM (usually
 * done by 11:00 AM); the customer puts the rental outside the door by 9:00 AM on the pickup day. No pickup on Shabbes
 * or Yom Tov: the pickup day is the next open day (Friday delivery -> Sunday pickup).
 */
export const DELIVERY_WINDOW = "9:00 AM – 12:00 PM";
export const PICKUP_BY = "9:00 AM";

/**
 * Item 42 (new plan, Abraham, Dec 2, 2026): Delivery settings > Rental days. The delivery window and the pickup time
 * are the Owner's (blank = today's 9:00 AM – 12:00 PM and 9:00 AM). Same-day reuse (a unit picked up in the morning can
 * go out again that day, as today), the pickup rule for each weekday and each item type's own times are kept here too;
 * the booking and stock rules read them once Claude connects them (RENTAL_RULES_CONNECTED).
 */
export const RENTAL_RULES_CONNECTED = false;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export type PickupRule = "next_open_day" | "same_day" | "two_days";
export const PICKUP_RULES: Record<PickupRule, string> = { next_open_day: "The next open day (as today)", same_day: "The same day", two_days: "Two open days later" };
export type TypeTimes = { window?: string; pickupBy?: string };
type St = Record<string, unknown> | null | undefined;

const TIME = /^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/;
export const validTime = (v: string) => TIME.test(v.trim());
/** Minutes after midnight for "9:00 AM". */
const minutes = (t: string) => {
  const [, h, m, ap] = t.trim().match(/^(\d{1,2}):(\d{2}) (AM|PM)$/)!;
  return ((Number(h) % 12) + (ap === "PM" ? 12 : 0)) * 60 + Number(m);
};
/** "9:00 AM – 12:00 PM" or "9:00 AM - 12:00 PM": two times, the second later (audit Dec 2, 2026: a backwards window was accepted). */
export function validWindow(v: string): boolean {
  const parts = v.split(/\s*[–-]\s*/);
  return parts.length === 2 && parts.every(validTime) && minutes(parts[0]) < minutes(parts[1]);
}
const tidyWindow = (v: string) => v.split(/\s*[–-]\s*/).map((x) => x.trim()).join(" – ");

function parseJson(raw: unknown): Record<string, unknown> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function parsePickupRules(raw: unknown): Partial<Record<(typeof WEEKDAYS)[number], PickupRule>> {
  const v = parseJson(raw);
  const out: Partial<Record<(typeof WEEKDAYS)[number], PickupRule>> = {};
  for (const d of WEEKDAYS) if (typeof v[d] === "string" && v[d] in PICKUP_RULES && v[d] !== "next_open_day") out[d] = v[d] as PickupRule;
  return out;
}

export function parseTypeTimes(raw: unknown): Record<string, TypeTimes> {
  const v = parseJson(raw);
  const out: Record<string, TypeTimes> = {};
  for (const [k, r] of Object.entries(v)) {
    if (!/^[a-z0-9_-]{1,40}$/.test(k) || !r || typeof r !== "object") continue;
    const w = String((r as TypeTimes).window ?? "").trim();
    const p = String((r as TypeTimes).pickupBy ?? "").trim();
    const t: TypeTimes = {};
    if (w && validWindow(w)) t.window = tidyWindow(w);
    if (p && validTime(p)) t.pickupBy = p;
    if (Object.keys(t).length) out[k] = t;
  }
  return out;
}

/** The delivery window and pickup time (for an item type when it has its own), from the settings. */
export function rentalTimes(st?: St, typeId?: string | null): { window: string; pickupBy: string } {
  const w = String(st?.rentalDeliveryWindow ?? "").trim();
  const p = String(st?.rentalPickupBy ?? "").trim();
  const own = typeId ? parseTypeTimes(st?.rentalTypeTimes)[typeId] : undefined;
  return {
    window: own?.window ?? (w && validWindow(w) ? tidyWindow(w) : DELIVERY_WINDOW),
    pickupBy: own?.pickupBy ?? (p && validTime(p) ? p : PICKUP_BY),
  };
}

/** Same-day reuse: On (today) unless the Owner turned it off. */
export const sameDayReuse = (st?: St) => String(st?.rentalSameDayReuse ?? "yes") !== "no";
