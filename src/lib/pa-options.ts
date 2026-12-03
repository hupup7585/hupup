/**
 * Pricing audit open questions (PA items, Dec 3, 2026): each open choice is an Owner selector or switch whose starting
 * value is exactly today's behavior. Nothing changes until the Owner picks another option. Any new customer or phone
 * words an option would use stay drafts (pending lines, never played in production until Abraham approves them).
 *
 * getSettings remembers the last settings load here (as payment-timing.ts does), so pure helpers that cannot wait for
 * the database (receipt labels, the second-day line) still follow the Owner's choice.
 */
export const PA_CHOICES = {
  /** PA-07: when the phone says the customer discount (box 156) */
  phoneDiscountSay: ["always", "percentOnly", "adminOnly"],
  /** PA-08: what happens to the offer words when an offer number changes */
  offerWordsOnNumberChange: ["fixed", "fromNumber", "warn", "refuse"],
  /** PA-09: the laser every Nth pack price on a booking of more than one day */
  laserPackMultiDay: ["kept", "lost", "perDay", "oneDayValue"],
  /** PA-10: does the phone say which discount was used */
  phoneSaysWhichDiscount: ["nothing", "applied", "appliedAndLeftOut"],
  /** PA-11: the older laser third pack switch against the newer every Nth pack numbers */
  laserPackOldSwitch: ["today", "ruleOnly", "oldFixed"],
  /** PA-12: the price of the first paddle boats */
  paddleBoatPriceMode: ["today", "fixed60"],
  /** PA-17: a customer discount whose end date has passed when the order is priced again */
  discountEndRule: ["drop", "byBookingDate", "keepUntilPaid"],
  /** PA-18: a Mutze Shabbos price over 100 percent */
  mutzeOverHundredScope: ["rentals", "everyItem"],
  /** PA-19: the free delivery promo in Chanukah and Chol Hamoed weeks */
  holidayDeliveryPromo: ["allowed", "followNoPromos", "blocked"],
  /** PA-20: the delivery price of "Other" catalog items */
  deliveryOtherPrice: ["bounce", "own", "none"],
  /** PA-21: laser tag and the "each extra item" delivery amount */
  deliveryLaserPackExtra: ["each", "laserAsOne"],
  /** PA-22: Setup, what counts as an item */
  setupCountRule: ["all", "rentalsOnly", "perItemTick"],
  /** PA-22: Setup on a booking of several days */
  setupDaysRule: ["firstUnpaidDay", "perDay", "perOrder"],
  /** PA-23: added fees set to Every Order or Between Two Dates */
  addedFeesAutomatic: ["waiting", "off"],
  /** PA-26: the date on the "Second day (50% off)" line */
  secondDayLineDate: ["today", "fridayDate", "mutzeShabbosSaturday", "labelOnly"],
  /** PA-27: the Friday plus Mutze Shabbos words when its days are not one and a half */
  friMutzeFactorWords: ["fixed", "fromFactor", "noDayCount", "refuseNon1.5"],
  /** PA-29: the Mutze Shabbos delivery label on receipts, the paid page and texts */
  mutzeDeliveryLabel: ["today", "draftB", "spokenPattern"],
} as const;
export type PaChoiceKey = keyof typeof PA_CHOICES;
export type PaChoice<K extends PaChoiceKey> = (typeof PA_CHOICES)[K][number];

/** The starting values (today's behavior): always the first option. */
export const PA_DEFAULTS = Object.fromEntries(Object.entries(PA_CHOICES).map(([k, v]) => [k, v[0]])) as { [K in PaChoiceKey]: PaChoice<K> };

let snapshot: Record<string, unknown> = {};
/** Called by getSettings with every load. */
export function rememberPaOptions(s: Record<string, unknown>) {
  snapshot = s;
}

/** The last settings load (for helpers that read a number with a choice). */
export const paSnapshot = () => snapshot;

/** The Owner's option for `key`, or today's option when the saved value is not one of the options. */
export function paChoice<K extends PaChoiceKey>(key: K, s: Record<string, unknown> = snapshot): PaChoice<K> {
  const v = String(s?.[key] ?? "");
  return ((PA_CHOICES[key] as readonly string[]).includes(v) ? v : PA_DEFAULTS[key]) as PaChoice<K>;
}

const on = (v: unknown) => v === true || v === "true" || v === "on";

// ---------- PA-07 ----------
/** Box 156 is said only when the Owner's choice allows it for this discount ("ten percent" vs "twenty five dollars"). */
export function phoneDiscountAllowed<T extends { spoken: string }>(disc: T | null, s: Record<string, unknown>): T | null {
  if (!disc) return null;
  const mode = paChoice("phoneDiscountSay", s);
  if (mode === "adminOnly") return null;
  if (mode === "percentOnly" && !/percent/.test(disc.spoken)) return null;
  return disc;
}

// ---------- PA-08 ----------
/** Draft words built from the offer numbers (shown in Admin only; never on a receipt until approved). */
export function offerWordsFromNumber(s: { thuSunTimes?: unknown; fourthSundayAfter?: unknown }): { thuSun: string; fourthSunday: string } {
  const t = Number(s.thuSunTimes);
  const times = Number.isFinite(t) && t >= 1 && t <= 3 ? t : 1.5;
  const a = Number(s.fourthSundayAfter);
  const after = Number.isInteger(a) && a >= 1 && a <= 10 ? a : 3;
  const nth = after + 1;
  const suffix = nth % 100 >= 11 && nth % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[nth % 10] ?? "th";
  return { thuSun: `Thursday to Sunday: ${times} times the rental`, fourthSunday: `${nth}${suffix} Sunday free` };
}

/** The numbers the fixed offer words were written for. */
export const OFFER_WORD_NUMBERS: Record<string, number> = { thuSunTimes: 1.5, fourthSundayAfter: 3 };

/**
 * An offer number saved on the Offers page while its words stay fixed: "warn" lets it through with a warning, "refuse"
 * saves nothing. "fixed" and "fromNumber" never stop a save (today).
 */
export function offerNumberCheck(after: Record<string, string>, s: Record<string, unknown>): { refuse: string | null; warn: string | null } {
  const mode = paChoice("offerWordsOnNumberChange", s);
  if (mode === "fixed" || mode === "fromNumber") return { refuse: null, warn: null };
  const off = Object.entries(after).filter(([k, v]) => k in OFFER_WORD_NUMBERS && Number(v) !== OFFER_WORD_NUMBERS[k]);
  if (!off.length) return { refuse: null, warn: null };
  const names = off.map(([k]) => (k === "thuSunTimes" ? "Thursday to Sunday times" : "Sundays in a row before the free one")).join(" and ");
  const text = `${names}: the offer words on receipts still say the old number (${off.map(([k]) => OFFER_WORD_NUMBERS[k]).join(", ")})`;
  return mode === "refuse" ? { refuse: text, warn: null } : { refuse: null, warn: text };
}

// ---------- PA-09 ----------
/**
 * The laser every Nth pack saving on a booking charged for `days` days (1.5, 2, ...). Today the pack price is part of
 * each line, so every day (and the half day) keeps it. Returns the change to the offer discount (positive = more off).
 *  - kept: as today (0)
 *  - lost: no pack saving at all on such a booking
 *  - perDay: the full saving for each calendar day the items are out (a half day counts as a day)
 *  - oneDayValue: the saving once; the extra days are charged the full pack price
 */
export function laserMultiDayDelta(mode: PaChoice<"laserPackMultiDay">, savingCents: number, days: number): number {
  if (!(savingCents > 0) || !(days > 1) || mode === "kept") return 0;
  if (mode === "lost") return -Math.round(savingCents * days);
  if (mode === "oneDayValue") return -Math.round(savingCents * (days - 1));
  return Math.round(savingCents * (Math.ceil(days) - days));
}

// ---------- PA-10 ----------
/** The name the draft line says for the discount used (from the order's offer note). */
export function discountNameSpoken(note: string | null | undefined): string | null {
  const n = (note ?? "").split(" + ")[0].trim();
  if (!n) return null;
  if (/^Customer discount: /.test(n)) return "your customer discount";
  if (/Sunday free$/.test(n)) return "the free Sunday offer";
  if (/^Thursday to Sunday/.test(n)) return "the Thursday to Sunday offer";
  return n;
}

/** Which draft lines play (none at today's choice). */
export function whichDiscountLines(mode: PaChoice<"phoneSaysWhichDiscount">, note: string | null | undefined, leftOut: boolean): { used: string | null; leftOut: boolean } {
  if (mode === "nothing") return { used: null, leftOut: false };
  const used = discountNameSpoken(note);
  return { used, leftOut: Boolean(used) && mode === "appliedAndLeftOut" && leftOut };
}

// ---------- PA-11 ----------
/** Is the pack price on: today the old switch decides; "ruleOnly" always follows the every Nth pack numbers. */
export const laserPackOn = (switchOn: boolean, mode: PaChoice<"laserPackOldSwitch">) => (mode === "ruleOnly" ? true : switchOn);
/** The pack numbers: "oldFixed" keeps the old switch's every 3rd pack at 50 percent. */
export const laserPackNumbers = (rule: { every: number; percent: number }, mode: PaChoice<"laserPackOldSwitch">) => (mode === "oldFixed" ? { every: 3, percent: 50 } : rule);

// ---------- PA-12 ----------
export const PADDLE_FIXED_CENTS = 6000;
/** The first boats' price: today's (the Admin price, else the catalog), or a fixed $60. */
export const paddleFirstPrice = (adminCents: number | null, mode: PaChoice<"paddleBoatPriceMode">) => (mode === "fixed60" ? PADDLE_FIXED_CENTS : adminCents);
/** Admin warning (switch, off to start): the boats whose catalog price is not the price charged. */
export function paddlePriceWarning(boats: { name: string; priceCents: number }[], s: Record<string, unknown>): string | null {
  if (!on(s.paddlePriceMismatchWarn)) return null;
  const set = String(s.paddleBoatPriceCents ?? "").trim();
  const charged = paddleFirstPrice(set === "" ? null : Number(set), paChoice("paddleBoatPriceMode", s));
  if (charged === null) return null;
  const off = boats.filter((b) => b.priceCents !== charged);
  if (!off.length) return null;
  return `Paddle boats are charged $${(charged / 100).toFixed(2)} each, but the catalog says ${off.map((b) => `${b.name} $${(b.priceCents / 100).toFixed(2)}`).join(", ")}.`;
}

// ---------- PA-18 ----------
/** A Mutze Shabbos price over 100 percent covers the rentals (today) or every item on the booking. */
export const mutzeOverHundredAll = (rule: { mode: string; percent?: number }, s: Record<string, unknown>) =>
  rule.mode === "percent" && (rule.percent ?? 100) > 100 && paChoice("mutzeOverHundredScope", s) === "everyItem";

// ---------- PA-19 ----------
/** Is the free delivery promo stopped on this date by the holiday choice? */
export function holidayStopsDeliveryPromo(week: string | null, s: Record<string, unknown>): boolean {
  if (!week) return false;
  const mode = paChoice("holidayDeliveryPromo", s);
  if (mode === "blocked") return true;
  if (mode === "followNoPromos") return on(s.holidayNoPromos);
  return false;
}

// ---------- PA-22 ----------
/** The items Setup counts. perItemTick: only the items the customer ticked (the ticking screen is still to be built). */
export function setupItemCount(lines: { productId: number; qty: number; rental: boolean }[], mode: PaChoice<"setupCountRule">, ticked?: number[]): number {
  if (mode === "rentalsOnly") return lines.filter((l) => l.rental).reduce((n, l) => n + l.qty, 0);
  if (mode === "perItemTick") return lines.filter((l) => (ticked ?? []).includes(l.productId)).reduce((n, l) => n + l.qty, 0);
  return lines.reduce((n, l) => n + l.qty, 0);
}

// ---------- PA-26 ----------
/** The date shown on the second-day line, or null for no date. `today` = the date today's rule shows (null when hidden). */
export function secondDayShownDate(o: { note: string | null; eventDate: string; secondDate: string; today: string | null }, s: Record<string, unknown> = snapshot): string | null {
  const mode = paChoice("secondDayLineDate", s);
  const friMutze = /^Friday and Mutze Shab/.test((o.note ?? "").trim());
  if (mode === "labelOnly") return null;
  if (mode === "fridayDate" && friMutze) return o.eventDate;
  if (mode === "mutzeShabbosSaturday" && friMutze) return o.secondDate;
  return o.today;
}

// ---------- PA-27 ----------
/** Draft words for Friday plus Mutze Shabbos by its days (only with "fromFactor"). */
export function friMutzeWords(days: number): string {
  const d = days === 1.5 ? "one and a half days" : days === 1 ? "one day" : days === 2 ? "two days" : days === 2.5 ? "two and a half days" : days === 3 ? "three days" : `${days} days`;
  return `Friday and Mutze Shabbos: ${d}`;
}
/** The receipt label for a Friday plus Mutze Shabbos extra charged for `days` days; null = today's label. */
export function friMutzeLabel(days: number, s: Record<string, unknown> = snapshot): string | null {
  if (days === 1.5) return null;
  const mode = paChoice("friMutzeFactorWords", s);
  if (mode === "fromFactor") return friMutzeWords(days);
  if (mode === "noDayCount") return "Friday and Mutze Shabbos";
  return null;
}
/** "refuseNon1.5": the Offers page refuses any Friday plus Mutze Shabbos days but one and a half. */
export const friMutzeDaysRefused = (v: string, s: Record<string, unknown>) => paChoice("friMutzeFactorWords", s) === "refuseNon1.5" && Number(v) !== 1.5;

// ---------- PA-29 ----------
export const MUTZE_LABEL_DRAFT_DEFAULT = "Mutze Shabbos delivery: from {time}";
/** The Mutze Shabbos delivery label as shown on the paid page, receipts and texts. */
export function mutzeLabelShown(label: string, s: Record<string, unknown> = snapshot): string {
  const m = /^Mutze Shabbos, delivery from (.+)$/.exec(label.trim());
  if (!m) return label;
  const mode = paChoice("mutzeDeliveryLabel", s);
  if (mode === "draftB") return String(s.mutzeDeliveryLabelDraft || MUTZE_LABEL_DRAFT_DEFAULT).replace("{time}", m[1]);
  if (mode === "spokenPattern") return `Mutze Shabbos, starting at ${m[1]}`;
  return label;
}
