import { addDays } from "@/lib/dates";
import { kinds } from "@/lib/jewish-calendar";
import { holidayWeek } from "@/lib/holiday-rentals";

/**
 * Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): "Add up my admin to change the Motze Shobbes price to
 * Different prices, sometimes 100% or 75% sometimes Just to take a minus of amount."
 *
 * A Mutze Shabbes booking (delivered Saturday night after Shabbes, picked up Sunday morning) is priced per rental
 * item from its one-day price, by an Owner setting with its own mode and value for Chanukah, Chol Hamoed and
 * regular weeks:
 *  - percent: a whole percent of the one-day price, 1 to 200 (100 = the full one-day price, 75 = 25 percent off);
 *  - minus: the one-day price minus a dollar amount (minus $20.00 on a $100.00 item = $80.00), never below $0.00.
 * One calculation everywhere: it is part of the order's offer line (bestOfferFor in offers.ts), so the booking
 * screen, cart, payment link, invoice, receipt and Bookkeeping all use the same total.
 * Not changed by this setting: Friday plus Mutze Shabbes (box 149, its own days setting) and a booking kept from
 * Saturday night through Sunday (any pickup other than that Sunday).
 * At 100 percent (the starting value, what a Mutze Shabbes booking costs today) nothing changes at all.
 */
export const MUTZE_PERIODS = ["chanukah", "cholHamoed", "regular"] as const;
export type MutzePeriod = (typeof MUTZE_PERIODS)[number];
export const MUTZE_PRICE_KEY: Record<MutzePeriod, "mutzePriceChanukah" | "mutzePriceCholHamoed" | "mutzePriceRegular"> = {
  chanukah: "mutzePriceChanukah",
  cholHamoed: "mutzePriceCholHamoed",
  regular: "mutzePriceRegular",
};
export const MUTZE_PERIOD_LABEL: Record<MutzePeriod, string> = { chanukah: "Chanukah", cholHamoed: "Chol Hamoed", regular: "Regular weeks" };
export const MUTZE_PRICE_DEFAULT = "percent:100";

export type MutzeRule = { mode: "percent"; percent: number } | { mode: "minus"; cents: number };
export type MutzePriceSettings = Partial<Record<(typeof MUTZE_PRICE_KEY)[MutzePeriod], unknown>>;

/** "percent:75" or "minus:2000" (cents). Anything else is the starting value, 100 percent. */
export function parseMutzeRule(v: unknown): MutzeRule {
  const m = /^(percent|minus):(\d+)$/.exec(String(v ?? "").trim());
  if (m) {
    const n = Number(m[2]);
    if (m[1] === "percent" && n >= 1 && n <= 200) return { mode: "percent", percent: n };
    if (m[1] === "minus" && n >= 0 && n <= 10_000_000) return { mode: "minus", cents: n };
  }
  return { mode: "percent", percent: 100 };
}
export const ruleToSetting = (r: MutzeRule) => (r.mode === "percent" ? `percent:${r.percent}` : `minus:${r.cents}`);

/** The Owner's form: mode "percent" with a whole number 1 to 200, or "minus" with dollars and cents. */
export function ruleFromForm(mode: string, value: string): MutzeRule | { error: string } {
  const v = value.trim();
  if (mode === "percent") {
    if (!/^\d{1,3}$/.test(v) || Number(v) < 1 || Number(v) > 200) return { error: "a whole percent from 1 to 200" };
    return { mode: "percent", percent: Number(v) };
  }
  if (mode === "minus") {
    const m = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(v);
    if (!m) return { error: "a dollar amount like 20 or 20.00" };
    return { mode: "minus", cents: Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0")) };
  }
  return { error: "percent or minus a dollar amount" };
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** The line on the order, cart, invoice and receipt: "Mutze Shabbes price (75% of one-day price)". */
export function mutzeLabel(r: MutzeRule): string {
  return r.mode === "percent" ? `Mutze Shabbes price (${r.percent}% of one-day price)` : `Mutze Shabbes price (one-day price minus ${money(r.cents)})`;
}

/** One item's Mutze Shabbes price from its one-day price. */
export function mutzeUnitCents(oneDayCents: number, r: MutzeRule): number {
  return r.mode === "percent" ? Math.round((oneDayCents * r.percent) / 100) : Math.max(0, oneDayCents - r.cents);
}

/** Is this booking Mutze Shabbes alone: a Shabbes Saturday, picked up that Sunday? */
export function isMutzeAlone(o: { eventDate: string; pickupDate: string | null }): boolean {
  if (!o.eventDate || new Date(`${o.eventDate}T12:00:00Z`).getUTCDay() !== 6) return false;
  return o.pickupDate === addDays(o.eventDate, 1) && kinds(o.eventDate).kinds.has("shabbos");
}

/** Which of the three settings applies to this Saturday. */
export const mutzePeriod = (saturday: string): MutzePeriod => holidayWeek(saturday) ?? "regular";

export const mutzeRuleFor = (saturday: string, s: MutzePriceSettings): MutzeRule => parseMutzeRule(s[MUTZE_PRICE_KEY[mutzePeriod(saturday)]]);

/** A plain example for the Admin page: "a $100.00 item costs $75.00". */
export const mutzeExample = (r: MutzeRule) => `a $100.00 item costs ${money(mutzeUnitCents(10_000, r))}`;

/**
 * The adjustment on the rental lines (positive = money off, negative = more than the one-day price, over 100
 * percent), with its line text. Null when the rule is 100 percent: the booking is priced exactly as before.
 */
export function mutzeAdjustment(lines: { qty: number; unitPriceCents: number }[], r: MutzeRule): { discountCents: number; note: string } | null {
  if (r.mode === "percent" && r.percent === 100) return null;
  const discountCents = lines.reduce((t, l) => t + l.qty * (l.unitPriceCents - mutzeUnitCents(l.unitPriceCents, r)), 0);
  return { discountCents, note: mutzeLabel(r) };
}

/**
 * Phone: Mutze Shabbes on regular weeks (Abraham, Nov 28, 2026, 10:40 PM: "Add the extra option ... But dont turn
 * it on."). Off (the starting value, and it stays off): the phone keeps its own rule. It can be switched on only once
 * Abraham approves the spoken lines for regular weeks (PHONE_MUTZE_REGULAR_WORDING_APPROVED below).
 */
// Hark for Abraham, Nov 30, 2026, 1:00-1:04 AM ET: the phone line is final (saturday_mutze_notice, then
// delivery_someone_home); the switch stays Off on the Offers page so Abraham can change it himself
export const PHONE_MUTZE_REGULAR_WORDING_APPROVED = true;
export const phoneMutzeRegularOn = (s: { phoneMutzeRegularWeeks?: unknown }) => PHONE_MUTZE_REGULAR_WORDING_APPROVED && (s.phoneMutzeRegularWeeks === true || s.phoneMutzeRegularWeeks === "true");

/** May the phone offer this Saturday night as Mutze Shabbes on a regular week? Never a Yom Tov night. */
export function phoneMutzeRegularWeek(saturday: string, s: { phoneMutzeRegularWeeks?: unknown }): boolean {
  if (new Date(`${saturday}T12:00:00Z`).getUTCDay() !== 6 || holidayWeek(saturday)) return false;
  const k = kinds(saturday).kinds;
  if (k.has("yomtov") || kinds(addDays(saturday, 1)).kinds.has("yomtov")) return false;
  return phoneMutzeRegularOn(s);
}

/**
 * Hark for Abraham, Nov 30, 2026, 12:58 AM ET (final flow): the caller picks a Saturday and Mutze Shabbes is offered
 * for that Saturday: Chanukah and Chol Hamoed weeks (Abraham, 1:00 AM, final: only those for now), plus regular weeks
 * only when "Phone offers Mutze Shabbes on regular weeks" is On (it stays Off; he can change it). Then the phone books Saturday night (pickup Sunday) instead of the closed message. A plain
 * Shabbes only (no Yom Tov that Saturday or Sunday), with Sunday open for the pickup.
 */
export function phoneMutzeSaturday(saturday: string, s: { phoneMutzeRegularWeeks?: unknown }, sundayClosed: (iso: string) => boolean): boolean {
  if (new Date(`${saturday}T12:00:00Z`).getUTCDay() !== 6) return false;
  const k = kinds(saturday).kinds;
  if (!k.has("shabbos") || k.has("yomtov") || kinds(addDays(saturday, 1)).kinds.has("yomtov")) return false;
  if (sundayClosed(addDays(saturday, 1))) return false;
  return Boolean(holidayWeek(saturday)) || phoneMutzeRegularWeek(saturday, s);
}


/**
 * Bug 2 (Books, parked Dec 2, 2026: "It should work even they have questions"): the Offers page's "Mutze Shabbos
 * Alone, Days Charged" box (holidayMutzeAloneDays) was saved but never used in the price. Abraham has not yet said how
 * it should combine with the Mutze Shabbos price above, so all three answers are built and the Owner picks one
 * (mutzeAloneDaysUse):
 *  - "off" (the starting value): the days box is not used; the price is exactly as today (the Mutze Shabbos price);
 *  - "daysTimesRule": each item's one-day price times the days, then the Mutze Shabbos price (percent or minus);
 *  - "daysOnly": each item's one-day price times the days; the Mutze Shabbos price is not used.
 * Draft: the line it puts on the receipt and invoice is new customer wording, so the choice is saved but changes no
 * price until Abraham approves it (MUTZE_DAYS_APPROVED). Until then every booking is priced as today.
 */
// Books BK-01 (Dec 3, 2026): "retired" = the percent-or-minus price only (as today) and the days box shown as Retired
export const MUTZE_DAYS_USES = ["off", "daysTimesRule", "daysOnly", "retired"] as const;
export type MutzeDaysUse = (typeof MUTZE_DAYS_USES)[number];
export const MUTZE_DAYS_USE_LABEL: Record<MutzeDaysUse, string> = {
  off: "Not used (as today): the Mutze Shabbos price only",
  daysTimesRule: "Days times the one-day price, then the Mutze Shabbos price",
  daysOnly: "Days times the one-day price only (the Mutze Shabbos price is not used)",
  retired: "Mutze Shabbos price only, and the days box retired",
};
/** Abraham's answer to bug 2 and the receipt line wording: false until he approves (then set true). */
export const MUTZE_DAYS_APPROVED = false;
export const parseMutzeDaysUse = (v: unknown): MutzeDaysUse => ((MUTZE_DAYS_USES as readonly string[]).includes(String(v)) ? (v as MutzeDaysUse) : "off");
const daysOf = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.5 && n <= 3 ? n : 1;
};
/** Draft receipt and invoice line (not shown to customers until approved). */
export const mutzeDaysLabelDraft = (use: MutzeDaysUse, days: number, r: MutzeRule) =>
  use === "daysOnly" ? `Mutze Shabbes price (${days} days)` : `${mutzeLabel(r).replace(/\)$/, "")}, ${days} days)`;

/**
 * The Mutze Shabbos alone adjustment with the days choice. With the choice "off", or before it is approved, it is
 * exactly mutzeAdjustment (today's price).
 */
export function mutzeAloneAdjustment(
  lines: { qty: number; unitPriceCents: number }[],
  r: MutzeRule,
  s: { mutzeAloneDaysUse?: unknown; holidayMutzeAloneDays?: unknown },
  approved = MUTZE_DAYS_APPROVED,
): { discountCents: number; note: string } | null {
  const use = parseMutzeDaysUse(s.mutzeAloneDaysUse);
  if (!approved || use === "off" || use === "retired") return mutzeAdjustment(lines, r);
  const days = daysOf(s.holidayMutzeAloneDays);
  const unit = (oneDay: number) => {
    const base = Math.round(oneDay * days);
    return use === "daysOnly" ? base : mutzeUnitCents(base, r);
  };
  const discountCents = lines.reduce((t, l) => t + l.qty * (l.unitPriceCents - unit(l.unitPriceCents)), 0);
  if (discountCents === 0 && days === 1 && (use === "daysOnly" || (r.mode === "percent" && r.percent === 100))) return null;
  return { discountCents, note: mutzeDaysLabelDraft(use, days, r) };
}
