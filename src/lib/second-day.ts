import { word } from "@/lib/customer-words";
import { kinds } from "@/lib/jewish-calendar";
import { friMutzeLabel, paSnapshot, secondDayShownDate } from "@/lib/pa-options";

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
// "Friday and Mutze Shabbes" is the spelling on orders saved before Nov 30, 2026 (A36); both count
const HALF_DAY_NOTES = ["Thursday to Sunday: 1.5 times the rental", "Friday and Mutze Shabbos: one and a half days", "Friday and Mutze Shabbes: one and a half days", "Closed day: one and a half days"];

export const isHalfDayExtra = (note: string | null | undefined) => HALF_DAY_NOTES.includes((note ?? "").trim());

/** The line for an offer that adds to the rentals (a negative offer discount). */
export function extraLineLabel(note: string | null | undefined, s: Record<string, unknown> = paSnapshot()): string {
  // Pricing audit PA-27: Friday plus Mutze Shabbos set to other than one and a half days ("fixed" = today's label)
  if (/^Friday and Mutze Shab/.test((note ?? "").trim())) {
    const d = Number(s.holidayFridayMutzeDays ?? 1.5);
    const own = friMutzeLabel(Number.isFinite(d) && d >= 1 && d <= 3 ? d : 1.5, s);
    if (own) return own;
  }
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

/**
 * Ocean balls on the second day at 50% off (Abraham, Nov 29, 2026, 12:51 AM ET) is held until he approves the phone's
 * ocean balls menu words for a two-day booking (decision 29): the menu says the one-day price, and a caller never pays
 * more than he heard. Until then the ocean balls are charged one day on every channel, as before.
 */
export const OCEAN_SECOND_DAY_LIVE = true; // decision 29 answered (Abraham, Nov 29, 2026, 3:48 PM): the ocean balls' second day is charged, and said

type SdItem = { qty: number; name: string; unitPriceCents: number; categoryName?: string | null };
const HALF_DAY_CATEGORY = /balloon|bounce|jump|inflatable|laser|paddle|boat/i; // offers.ts isRental

/**
 * The second day as one line per item (Abraham, Nov 29, 2026, 12:51 AM ET): Wheel Thrill $165 and 200 ocean balls $10
 * on Monday, then "Tue, Dec 1, 2026 – Second day (50% off)" for each: $82.50 and $5.00. First-day items come first,
 * then every second-day item. Null when the booking is not a one-and-a-half-day booking, or when the per-item halves do
 * not add up to the booking's extra (an older booking priced before this rule): then the one line as before.
 */
export function secondDayItemLines(items: SdItem[], o: { offerNote: string | null; offerDiscountCents: number | null; eventDate: string }, ocean = OCEAN_SECOND_DAY_LIVE, s: Record<string, unknown> = paSnapshot()) {
  if (!isHalfDayExtra(o.offerNote) || (o.offerDiscountCents ?? 0) >= 0) return null;
  // Q26 (Abraham, Dec 2, 2026, 12:07 AM): over a closed day (and Friday plus Mutze Shabbos) EVERY item has its second
  // day, no exceptions; Thursday to Sunday stays the rentals and the ocean balls
  const every = !(o.offerNote ?? "").trim().startsWith("Thursday to Sunday");
  const lines = items
    .filter((i) => (i.qty > 0 && every) || (i.qty > 0 && !/ocean/i.test(i.categoryName ?? "") ? HALF_DAY_CATEGORY.test(i.categoryName ?? "") : i.qty > 0 && ocean && /ocean/i.test(i.categoryName ?? "")))
    .map((i) => ({ name: i.name, qty: i.qty, unitCents: Math.round(i.unitPriceCents / 2), cents: Math.round((i.qty * i.unitPriceCents) / 2) }));
  if (!lines.length || lines.reduce((t, l) => t + l.cents, 0) !== -(o.offerDiscountCents ?? 0)) return null;
  const date = secondDayDate(o.offerNote, o.eventDate);
  // Deep check (Hark, Nov 29, 1:55 AM): Abraham never approved a Shabbes or Yom Tov date on a receipt (Friday plus
  // Mutze Shabbes, a closed day): such a line shows no date until he decides (Open decisions 30)
  const k = kinds(date).kinds;
  const rest = k.has("shabbos") || k.has("yomtov");
  // Pricing audit PA-26: the Owner's choice of date ("today" = the rule above)
  const shown = secondDayShownDate({ note: o.offerNote, eventDate: o.eventDate, secondDate: date, today: rest ? null : date }, s);
  return { firstDay: lineDate(o.eventDate), secondDay: shown ? lineDate(shown) : null, label: shown ? `${lineDate(shown)} – ${word("receipt.secondDay")}` : word("receipt.secondDay"), lines };
}
