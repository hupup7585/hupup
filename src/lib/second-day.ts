import { word } from "@/lib/customer-words";

/**
 * "Second day (50% off)" (Abraham, Nov 28, 2026, 11:35 PM, his exact label): a booking charged one and a half days
 * (Thursday to Sunday, a closed day booked from the day before, Friday plus Mutze Shabbes) shows the extra half day as
 * its own line with that label and its amount, so the lines add up to the total: one $200.00 item for 1.5 days is
 * "1 × item $200.00" and "Second day (50% off) $100.00". Never "Rentals".
 * Any other extra (a two-day closed day in Chanukah or Chol Hamoed, a Mutze Shabbes price over 100 percent) keeps
 * its own name.
 */
export const SECOND_DAY_LABEL = "Second day (50% off)";

/** The offer notes saved on a one-and-a-half-day booking (offers.ts). */
const HALF_DAY_NOTES = ["Thursday to Sunday: 1.5 times the rental", "Friday and Mutze Shabbes: one and a half days", "Closed day: one and a half days"];

export const isHalfDayExtra = (note: string | null | undefined) => HALF_DAY_NOTES.includes((note ?? "").trim());

/** The line for an offer that adds to the rentals (a negative offer discount). */
export function extraLineLabel(note: string | null | undefined): string {
  // the Owner's words (Settings > Wording; "Second day (50% off)" to start)
  if (isHalfDayExtra(note)) return word("receipt.secondDay");
  return (note ?? "").trim() || word("receipt.secondDay");
}

/** "Tue, Dec 1, 2026" (Abraham's example, Nov 29, 2026). */
export function lineDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

/** The second day of a one-and-a-half-day booking: the next day; Thursday to Sunday: the Sunday (proposed, Open decisions). */
export function secondDayDate(note: string | null | undefined, eventDate: string): string {
  const d = new Date(`${eventDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((note ?? "").trim().startsWith("Thursday to Sunday") ? 3 : 1));
  return d.toISOString().slice(0, 10);
}

type SdItem = { qty: number; name: string; unitPriceCents: number; categoryName?: string | null };
const HALF_DAY_CATEGORY = /balloon|bounce|jump|inflatable|laser|paddle|boat|ocean/i; // offers.ts isHalfDayLine

/**
 * The second day as one line per item (Abraham, Nov 29, 2026, 12:51 AM ET): Wheel Thrill $165 and 200 ocean balls $10
 * on Monday, then "Tue, Dec 1, 2026 – Second day (50% off)" for each: $82.50 and $5.00. First-day items come first,
 * then every second-day item. Null when the booking is not a one-and-a-half-day booking, or when the per-item halves do
 * not add up to the booking's extra (an older booking priced before this rule): then the one line as before.
 */
export function secondDayItemLines(items: SdItem[], o: { offerNote: string | null; offerDiscountCents: number | null; eventDate: string }) {
  if (!isHalfDayExtra(o.offerNote) || (o.offerDiscountCents ?? 0) >= 0) return null;
  const lines = items
    .filter((i) => i.qty > 0 && HALF_DAY_CATEGORY.test(i.categoryName ?? ""))
    .map((i) => ({ name: i.name, qty: i.qty, unitCents: Math.round(i.unitPriceCents / 2), cents: Math.round((i.qty * i.unitPriceCents) / 2) }));
  if (!lines.length || lines.reduce((t, l) => t + l.cents, 0) !== -(o.offerDiscountCents ?? 0)) return null;
  const date = secondDayDate(o.offerNote, o.eventDate);
  return { firstDay: lineDate(o.eventDate), secondDay: lineDate(date), label: `${lineDate(date)} – ${word("receipt.secondDay")}`, lines };
}
