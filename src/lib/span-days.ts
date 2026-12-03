/**
 * New plan CR-5 (Complete Rental p6 §4.1 "money never in floating point", plan item 34; Abraham's rules, Dec 3, 2026,
 * 1:39 PM ET: today's behavior stays the default; additive migrations only). Migration 0175.
 *
 * A closed day booked from the day before to the day after is charged as span days (closedDayPriceTimes, 1.5 to start;
 * the Owner may set 1 to 3, for example 1.25 or 1.3, and 2 on Chanukah and Chol Hamoed). So a fractional span is
 * possible today. It is saved in orders.span_days, a `real` (a 4-byte floating-point number): 1.5 is stored exactly, but
 * 1.3 is stored as 1.2999999523. Changing that column's type is refused by scripts/check-migrations.mjs, so:
 *
 * - Switch fractionalSpanOn (General Settings), OFF by default = exactly today: only span_days is written and read, and
 *   the closed-day extra is Math.round(price × (times − 1)) as before.
 * - ON: the span is also written to span_days_exact (numeric(5,2), two decimals) and read from it when it is there
 *   (span_days is still written, so turning the switch off again falls back to today). The extra is worked out in whole
 *   hundredths: price × (times − 1) × 100, rounded to a whole number, then divided by 100 and rounded to the cent, so
 *   1.5 days is exactly 1.5 × the price and 1.15 days is exactly 1.15 × the price (in floating point, 1.15 − 1 is
 *   0.1499999..., which loses the half cent).
 */

const isOn = (v: unknown) => v === true || v === "true" || v === "on";
export const fractionalSpanOnIn = (s: Record<string, unknown> | null | undefined) => isOn(s?.fractionalSpanOn);

export async function fractionalSpanOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return fractionalSpanOnIn((await getSettings()) as unknown as Record<string, unknown>);
}

/** The span rounded to two decimals, the precision of span_days_exact. */
export const exactSpan = (days: number) => Math.round(days * 100) / 100;

/** The columns to save for a span (null = no span). Off: span_days only, as today. */
export function spanColumns(days: number | null | undefined, on: boolean): { spanDays: number | null; spanDaysExact?: string | null } {
  const d = days ?? null;
  if (!on) return { spanDays: d };
  // span_days keeps today's value (the phone line matches a held order by it); the exact copy has two decimals
  return { spanDays: d, spanDaysExact: d === null ? null : exactSpan(d).toFixed(2) };
}

/** The span to price with. Off: span_days, as today. On: span_days_exact when it is saved, else span_days. */
export function spanOf(row: { spanDays?: number | string | null; spanDaysExact?: number | string | null }, on: boolean): number | null {
  if (on && row.spanDaysExact !== null && row.spanDaysExact !== undefined && row.spanDaysExact !== "") return Number(row.spanDaysExact);
  return row.spanDays === null || row.spanDays === undefined ? null : Number(row.spanDays);
}

/**
 * The extra cents for `base` cents charged `extra` more times (for example 0.5 for a 1.5-day span). Off: as today.
 * On: in whole hundredths, exact to the cent.
 */
export function extraCents(base: number, extra: number, on: boolean): number {
  if (!on) return Math.round(base * extra);
  return Math.round((base * Math.round(extra * 100)) / 100);
}
