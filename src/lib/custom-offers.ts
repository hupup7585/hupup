/**
 * Offers as a list (new plan item 49, Abraham, Dec 2, 2026, 1:34 AM ET): the Owner builds new offers in Admin > Offers
 * from building blocks: which items (item types or categories), which days (weekdays and/or a date range of the
 * booking's date), how much (a percent off, dollars off, or a times-the-price multiplier), on every item or only every
 * Nth one (a set number), and a minimum order. Each offer has On/Off, a priority (its place in the list) and
 * "combine with other discounts" Yes/No. An offer the blocks can't express is saved with what it should do and marked
 * "Needs Claude to connect": it never applies until it is connected.
 *
 * With the list empty (nothing set in Admin) every price is exactly as before (rule R5).
 */
export type OfferKind = "percent" | "dollar" | "multiplier";
export type CustomOffer = {
  id: string;
  name: string;
  on: boolean;
  /** Yes: adds on top of the other discounts. No: competes with them; the bigger saving wins. */
  combine: boolean;
  /** Item types (Catalog > Item types) it covers; none chosen = every rental item. */
  kinds: string[];
  /** Categories it covers (by id); none chosen = by item type only. */
  categoryIds: number[];
  /** Weekdays of the booking's date, 0 Sunday to 6 Saturday; none chosen = any day. */
  weekdays: number[];
  /** The booking's date from and to (YYYY-MM-DD, both optional). */
  start: string;
  end: string;
  type: OfferKind;
  /** percent: 1 to 100; dollar: cents off; multiplier: times the price (0.5 = half, 1.5 = one and a half). */
  value: number;
  /** Only every Nth matching item (e.g. 3 = every 3rd); 0 or 1 = every matching item. */
  setNumber: number;
  /** The rental total (full prices) must be at least this, in cents; 0 = no minimum. */
  minOrderCents: number;
  /** Set when the blocks can't express the offer: what it should do. It never applies until Claude connects it. */
  needsClaude: string;
  /**
   * Item 50 (Admin > Discounts): who gets it. everyone (default), firstBooking (the customer's first booking),
   * organization (a school or organization: the phone numbers listed), coupon (a code the customer gives).
   */
  who?: Who;
  /** organization: its phone numbers (+1...). */
  phones?: string[];
  /** coupon: the code. */
  code?: string;
};
export type Who = "everyone" | "firstBooking" | "organization" | "coupon";
export const WHO: Who[] = ["everyone", "firstBooking", "organization", "coupon"];
export const WHO_LABEL: Record<Who, string> = { everyone: "Everyone", firstBooking: "First Booking", organization: "School or Organization", coupon: "Coupon Code" };
/** A coupon code has no box to be typed in yet (website, phone and pay page belong to other sections). */
export const COUPON_PENDING = "A coupon code needs a box where the customer types it (website, phone or pay page)";

export const NEEDS_CLAUDE = "Needs Claude to connect";

const KINDS = new Set(["percent", "dollar", "multiplier"]);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};

/** One saved offer, cleaned (anything odd falls back to "does nothing"). */
export function cleanOffer(x: unknown, i = 0): CustomOffer | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Record<string, unknown>;
  const name = String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return null;
  const type = KINDS.has(String(r.type)) ? (String(r.type) as OfferKind) : "percent";
  const value = Number(r.value);
  return {
    id: String(r.id ?? `offer${i + 1}`).slice(0, 40) || `offer${i + 1}`,
    name,
    on: r.on === true,
    combine: r.combine === true,
    kinds: Array.isArray(r.kinds) ? r.kinds.map(String).filter(Boolean).slice(0, 20) : [],
    categoryIds: Array.isArray(r.categoryIds) ? r.categoryIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 50) : [],
    weekdays: Array.isArray(r.weekdays) ? [...new Set(r.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : [],
    start: ISO.test(String(r.start ?? "")) ? String(r.start) : "",
    end: ISO.test(String(r.end ?? "")) ? String(r.end) : "",
    type,
    value: Number.isFinite(value) && value > 0 ? value : 0,
    setNumber: int(r.setNumber, 0, 20, 0),
    minOrderCents: int(r.minOrderCents, 0, 10_000_000, 0),
    needsClaude: String(r.needsClaude ?? "").replace(/\s+/g, " ").trim().slice(0, 500),
    ...whoFields(r),
  };
}

function whoFields(r: Record<string, unknown>): Pick<CustomOffer, "who" | "phones" | "code"> {
  const who = WHO.includes(r.who as Who) ? (r.who as Who) : undefined;
  if (!who || who === "everyone") return who ? { who } : {};
  if (who === "organization") return { who, phones: Array.isArray(r.phones) ? r.phones.map(String).filter((x) => /^\+1\d{10}$/.test(x)).slice(0, 200) : [] };
  if (who === "coupon") return { who, code: String(r.code ?? "").trim().toUpperCase().slice(0, 40) };
  return { who };
}

/** What we know about the customer, for the "who" of a discount rule. */
export type WhoContext = { firstBooking: boolean; phone: string | null };
/** Whether this rule's "who" matches (a coupon never does until it is connected). */
export function whoMatches(o: CustomOffer, c: WhoContext): boolean {
  if (!o.who || o.who === "everyone") return true;
  if (o.who === "firstBooking") return c.firstBooking;
  if (o.who === "organization") return Boolean(c.phone && o.phones?.includes(c.phone));
  return false;
}

export function parseOffers(raw: unknown): CustomOffer[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v.map((x, i) => cleanOffer(x, i)).filter((x): x is CustomOffer => Boolean(x)).slice(0, 50);
}

/** The value checks for one offer from the Admin form; a list of plain problems (empty = fine). */
export function offerProblems(o: CustomOffer): string[] {
  const bad: string[] = [];
  if (o.needsClaude) return bad; // saved as pending: it never applies
  if (o.type === "percent" && !(o.value > 0 && o.value <= 100)) bad.push(`${o.name}: a percent from 1 to 100`);
  if (o.type === "dollar" && !(o.value > 0)) bad.push(`${o.name}: dollars off more than $0.00`);
  if (o.type === "multiplier" && !(o.value > 0 && o.value <= 5 && o.value !== 1)) bad.push(`${o.name}: times the price from 0.05 to 5 (not 1)`);
  if (o.start && o.end && o.end < o.start) bad.push(`${o.name}: the end date is before the start date`);
  return bad;
}

type Line = { id: number; qty: number; unitPriceCents: number; category: string; kind?: string; categoryId?: number | null };
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/**
 * What this offer changes on these lines: positive = money off, negative = extra (a multiplier above 1). 0 when it
 * doesn't apply (off, pending, wrong day or date, no matching items, under the minimum).
 * `rentals`: the lines the offers cover (rental items at full prices); `rentalsTotal` for the minimum.
 */
export function offerCents(o: CustomOffer, eventDate: string, rentals: Line[], rentalsTotal: number): number {
  if (!o.on || o.needsClaude || o.value <= 0) return 0;
  if (o.weekdays.length && !o.weekdays.includes(weekday(eventDate))) return 0;
  if (o.start && eventDate < o.start) return 0;
  if (o.end && eventDate > o.end) return 0;
  if (rentalsTotal < o.minOrderCents) return 0;
  const match = rentals.filter((l) => {
    if (!o.kinds.length && !o.categoryIds.length) return true;
    return (l.kind != null && o.kinds.includes(l.kind)) || (l.categoryId != null && o.categoryIds.includes(l.categoryId));
  });
  // every unit, or only every Nth unit (counted across the matching items in order)
  const units: number[] = [];
  for (const l of match) for (let i = 0; i < l.qty; i++) units.push(l.unitPriceCents);
  const n = o.setNumber > 1 ? o.setNumber : 1;
  const counted = units.filter((_, i) => i % n === n - 1);
  const base = counted.reduce((t, c) => t + c, 0);
  if (!base) return 0;
  if (o.type === "percent") return Math.round((base * Math.min(100, o.value)) / 100);
  if (o.type === "dollar") return Math.min(base, Math.round(o.value));
  return Math.round(base * (1 - o.value));
}

/** Every setting the Offers page saves (its "Undo the last change" covers these). */
export const OFFERS_PAGE_KEYS = [
  "laserThirdSetHalfOn", "offerThuSunOn", "offerFourthSundayOn", "thuSunTimes", "fourthSundayAfter", "laserPackEvery", "laserPackPercent", "customOffers", "offerWordsDraft", "offersIntro",
  "holidayPerDayChanukah", "holidayPerDayCholHamoed", "holidayNoPromos", "holidayPickupAfterShabbesMin", "staffMutzeDeliveryAfterMin", "holidaySundayPickup", "mutzeNightCutoff", "holidayFridayMutzeDays", "holidayMutzeAloneDays", "mutzeAloneDaysUse",
  "mutzePriceChanukah", "mutzePriceCholHamoed", "mutzePriceRegular", "phoneMutzeRegularWeeks",
];
/** Item 50: the discount rules on the Discounts page (its Undo covers these). */
export const DISCOUNTS_PAGE_KEYS = ["discountRules"];

/** Dollars typed in a box ("12", "12.50", "$12.50") to cents; NaN when it isn't a number. */
const dollars = (raw: string) => {
  const t = raw.replace(/[$,\s]/g, "");
  return t === "" ? 0 : /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
};

/** One offer from the Admin form (get = FormData.get / getAll). Returns the offer or the plain problems. */
export function offerFromForm(get: (k: string) => string, getAll: (k: string) => string[], id: string): { offer: CustomOffer } | { errors: string[] } {
  const errors: string[] = [];
  const name = get("name").replace(/\s+/g, " ").trim();
  if (!name) errors.push("Give the offer a name");
  if (name.length > 80) errors.push("Keep the name to 80 characters or fewer");
  const type = (KINDS.has(get("type")) ? get("type") : "percent") as OfferKind;
  const rawValue = get("value").trim();
  const needsClaude = get("needsClaude").replace(/\s+/g, " ").trim().slice(0, 500);
  let value = type === "dollar" ? dollars(rawValue) : Number(rawValue);
  if (needsClaude && rawValue === "") value = 0;
  else if (!Number.isFinite(value)) errors.push(type === "dollar" ? "Dollars off: a dollar amount like 10 or 12.50" : "The amount: a number");
  const min = dollars(get("minOrder"));
  if (!Number.isFinite(min)) errors.push("Minimum order: a dollar amount like 100 or 150.00");
  const setRaw = get("setNumber").trim();
  const setNumber = setRaw === "" ? 0 : Number(setRaw);
  if (!Number.isInteger(setNumber) || setNumber < 0 || setNumber > 20) errors.push("Every Nth item: a whole number from 0 to 20 (0 or 1 = every item)");
  const start = get("start").trim();
  const end = get("end").trim();
  if (start && !ISO.test(start)) errors.push("Start date: a date");
  if (end && !ISO.test(end)) errors.push("End date: a date");
  const offer: CustomOffer = {
    id,
    name: name.slice(0, 80),
    on: get("on") === "on",
    combine: get("combine") === "yes",
    kinds: getAll("kinds").filter(Boolean),
    categoryIds: getAll("categoryIds").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0),
    weekdays: [...new Set(getAll("weekdays").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort(),
    start,
    end,
    type,
    value: Number.isFinite(value) ? value : 0,
    setNumber: Number.isInteger(setNumber) ? setNumber : 0,
    minOrderCents: Number.isFinite(min) ? min : 0,
    needsClaude,
  };
  const who = get("who");
  if (who && who !== "everyone") {
    if (!WHO.includes(who as Who)) errors.push("Who gets it: pick one from the list");
    else if (who === "organization") {
      const raw = get("phones").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
      const phones: string[] = [];
      for (const x of raw) {
        const d = x.replace(/\D/g, "");
        const e = d.length === 10 ? `+1${d}` : d.length === 11 && d.startsWith("1") ? `+${d}` : null;
        if (e) phones.push(e);
        else errors.push(`Phone ${x}: a US phone number like 845-415-7585`);
      }
      if (!raw.length) errors.push("School or organization: add at least one phone number");
      Object.assign(offer, { who, phones: [...new Set(phones)] });
    } else if (who === "coupon") {
      const code = get("code").trim().toUpperCase();
      if (!/^[A-Z0-9-]{3,40}$/.test(code)) errors.push("Coupon code: 3 to 40 letters, numbers or dashes");
      Object.assign(offer, { who, code, needsClaude: offer.needsClaude || COUPON_PENDING });
    } else Object.assign(offer, { who });
  } else if (who === "everyone") offer.who = "everyone";
  if (name) errors.push(...offerProblems(offer));
  return errors.length ? { errors } : { offer };
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
/** The offer in one plain sentence (Admin only). */
export function describeOffer(o: CustomOffer, kindLabel: (k: string) => string = (k) => k, catName: (id: number) => string = (id) => `category ${id}`): string {
  if (o.needsClaude) return `${NEEDS_CLAUDE}: ${o.needsClaude}${o.who === "coupon" && o.code ? ` (code ${o.code})` : ""}`;
  const how = o.type === "percent" ? `${o.value}% off` : o.type === "dollar" ? `${money(o.value)} off` : `${o.value} times the price of`;
  const what = [...o.kinds.map(kindLabel), ...o.categoryIds.map(catName)];
  const items = what.length ? what.join(", ") : "every rental item";
  const nth = o.setNumber > 1 ? `every ${ordinal(o.setNumber)} item of ` : "";
  const days = o.weekdays.length ? ` on ${o.weekdays.map((d) => DAY_NAMES[d]).join(", ")}` : "";
  const dates = o.start && o.end ? ` from ${o.start} to ${o.end}` : o.start ? ` from ${o.start}` : o.end ? ` until ${o.end}` : "";
  const min = o.minOrderCents ? `, with rentals of at least ${money(o.minOrderCents)}` : "";
  const who = o.who === "firstBooking" ? " on a customer's first booking" : o.who === "organization" ? ` for ${o.phones?.length ?? 0} phone number${o.phones?.length === 1 ? "" : "s"}` : "";
  return `${how} ${nth}${items}${who}${days}${dates}${min}. ${o.combine ? "Adds on top of other discounts." : "Not with other discounts: the bigger saving wins."}`;
}

/**
 * Question 49 parked for Abraham (Dec 2, 2026): draft words for the Thursday to Sunday order note and the free Sunday
 * offer name, for when those numbers change. Stored only; today's words stay in use (the notes are matched by their
 * words on receipts and in the second-day line, so approved words need Claude to connect them).
 */
export type OfferWordsDraft = { thuSunNote: string; fourthSundayName: string };
export function parseOfferWordsDraft(raw: unknown, today: OfferWordsDraft): OfferWordsDraft {
  let v: Partial<OfferWordsDraft> = {};
  try {
    v = typeof raw === "string" && raw.trim() ? JSON.parse(raw) : typeof raw === "object" && raw ? (raw as Partial<OfferWordsDraft>) : {};
  } catch {
    v = {};
  }
  const t = (x: unknown, d: string) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 120) : d);
  return { thuSunNote: t(v.thuSunNote, today.thuSunNote), fourthSundayName: t(v.fourthSundayName, today.fourthSundayName) };
}
