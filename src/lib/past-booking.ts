/**
 * Decided item A17 (Abraham, Nov 28, 2026): past days can't be booked (the default). The listed alternative,
 * ownerPastDayBooking (All Settings, Bookings, Off): the Owner may book a past day (up to 60 days back, for an order
 * that was missed), and each one is written in the Activity log. Everyone else, and the phone and the website, never.
 */
export const PAST_DAYS_BACK = 60;
export const ownerPastDayBooking = (st: Record<string, unknown> | null | undefined) => st?.ownerPastDayBooking === true;
export const pastOkFor = (role: string, st: Record<string, unknown> | null | undefined) => role === "owner" && ownerPastDayBooking(st);

/** null = the date is fine; else the refusal ("That date is in the past.", as today). */
export function pastDateRefusal(date: string, today: string, role: string, st: Record<string, unknown> | null | undefined): string | null {
  if (date >= today) return null;
  if (!pastOkFor(role, st)) return "That date is in the past.";
  const back = (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000;
  return back > PAST_DAYS_BACK ? `That date is more than ${PAST_DAYS_BACK} days in the past.` : null;
}

/** Decided item A17: the month view in New Booking (calendarMonthView, Off): whole months, the arrows move a month. */
export const calendarMonthView = (st: Record<string, unknown> | null | undefined) => st?.calendarMonthView === true;
