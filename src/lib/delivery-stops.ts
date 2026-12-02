import { addDays, todayISO } from "@/lib/dates";

/**
 * Admin deep audit (Dec 1, 2026): a booked order still to be delivered. Confirmed, or a booking already partly paid that
 * waits for the rest with no hold end time (items added after it was paid and a payment link sent for the difference;
 * deep check V43). Such a booking keeps its items, so it must stay on the Deliveries screen and can be delivered like a
 * pay-on-delivery order; an unpaid hold (with an end time) never shows.
 */
export function toDeliver(o: { status: string; paidCents?: number | null; holdExpiresAt?: Date | string | null }): boolean {
  return o.status === "CONFIRMED" || (o.status === "PENDING_PAYMENT" && (o.paidCents ?? 0) > 0 && !o.holdExpiresAt);
}
/** A stop on the Deliveries screen: still to deliver, delivered, or picked up. */
export const onDeliveries = (o: { status: string; paidCents?: number | null; holdExpiresAt?: Date | string | null }) => toDeliver(o) || o.status === "DELIVERED" || o.status === "PICKED_UP";

/** Is this order one of the current delivery or pickup stops (today, or yesterday's late stop)? */
export function isCurrentStop(o: { status: string; eventDate: string | null; pickupDate: string | null; paidCents?: number | null; holdExpiresAt?: Date | string | null }, now = new Date()): boolean {
  const days = [todayISO(now), addDays(todayISO(now), -1)];
  return onDeliveries(o) && (days.includes(o.eventDate ?? "") || days.includes(o.pickupDate ?? ""));
}

/**
 * Extra check HD3 (Nov 27, 2026): is this one stop (the delivery on the event day, the pickup on the pickup day) a current
 * stop (from the day before until yesterday's late one)? A Delivery login can only mark done, change the stage or add a photo for these.
 */
export function isCurrentStopFor(o: { eventDate: string | null; pickupDate: string | null }, stop: "delivery" | "pickup", now = new Date()): boolean {
  const day = stop === "delivery" ? o.eventDate : (o.pickupDate ?? o.eventDate);
  // the day before (as Delivered allows, deep check 0600 M55), the day itself, or yesterday's late stop
  return Boolean(day) && [addDays(todayISO(now), 1), todayISO(now), addDays(todayISO(now), -1)].includes(day!);
}
export const NOT_CURRENT_STOP = "You can only update a stop from the day before it until the day after.";

/**
 * Extra check HD1 (Nov 27, 2026): drivers see no prices. Order notes also hold system lines about money ("Second payment
 * of $... refund it", "Paid $X of $Y", payment link choices); for a Delivery login every sentence about money or
 * payment is left out, and the delivery directions stay.
 */
export function driverNotes(notes: string | null | undefined): string {
  if (!notes) return "";
  // Deep check re-check (Nov 28, 2026): each line is split on its own (a line with no full stop no longer runs into the
  // next one, so a money line can't hide the gate code above it), and only money words hide a sentence (everyday words
  // like "total", "tip" or "balance" in directions stay)
  const money = /\$\s?\d|\b\d+\.\d{2}\b|\b(paid|unpaid|payment|payments|pay link|payment link|refund|refunds|refunded|sola|stripe|card ending|overpayment|deposit)\b/i;
  // Admin bug 2 (Dec 1, 2026, deep check 11-28 18:00 HD1): a sentence that gives a way in (gate, door or lockbox code,
  // keypad, buzzer...) is never hidden whole. Its money parts (between commas, semicolons or dashes) are left out and
  // any dollar amount still in it is removed, so the driver keeps the code and still sees no prices.
  const access = /\b(gate|code|codes|door|lock|lockbox|keypad|buzz|buzzer|intercom|entry|entrance|passcode|password|combo|combination)\b/i;
  const dollars = /\$\s?\d[\d,]*(?:\.\d{1,2})?/g;
  const moneyPart = (t: string) => /\$\s?\d/.test(t) || /\b(paid|unpaid|payment|payments|pay link|payment link|refund|refunds|refunded|sola|stripe|card ending|overpayment|deposit)\b/i.test(t);
  const keepAccess = (sentence: string) =>
    sentence
      .split(/\s*(?:[,;]|\s[-–—]\s)\s*/)
      .filter((part) => part.trim() && (access.test(part) || !moneyPart(part)))
      .map((part) => part.replace(dollars, ""))
      .map((part) => (moneyPart(part) ? part.replace(/\b\d+\.\d{2}\b/g, "") : part)) // "paid 50.00" in the same part
      .join(", ")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.!?])/g, "$1")
      .trim();
  return notes
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?])\s+/)
        .map((s) => (s.trim() && money.test(s) && access.test(s) ? keepAccess(s) : s))
        .filter((s) => s.trim() && (access.test(s) || !money.test(s)))
        .join(" ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n")
    .trim();
}
