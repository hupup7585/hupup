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
