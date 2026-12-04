/**
 * A50 / A51 (Complete Rental System checklist p.24): staff text alerts for new bookings. Today only the Owner's phone
 * (ADMIN_PHONE) gets "New paid order" (unchanged). Two Admin settings, both Off (each text costs money, about $0.008):
 *  - bookingAlertPhones: more staff phones that get the same text for every new paid booking (A51). Empty = today.
 *  - shortNoticeAlertHours: an order for a day within this many hours also texts "Short notice" to the Owner and these
 *    phones (A50). 0 = Off (today).
 * Staff words only (never sent to customers). Each phone gets one text per order.
 */
import { toE164 } from "@/lib/phone";
import { TZ } from "@/lib/dates";

export function bookingAlertPhones(s: Record<string, unknown>, owner?: string | null): string[] {
  const own = owner ? toE164(owner) : null;
  const seen = new Set<string>();
  for (const raw of String(s.bookingAlertPhones ?? "").split(/[\n,]+/)) {
    const p = toE164(raw.trim());
    if (p && p !== own) seen.add(p);
  }
  return [...seen];
}

export function shortNoticeHours(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.shortNoticeAlertHours ?? 0));
  return Number.isFinite(n) && n > 0 ? Math.min(168, n) : 0;
}

const nyDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** True when the event day is today or falls within the chosen hours from now (New York days). Pure. */
export function isShortNotice(eventDate: string, now: Date, hours: number): boolean {
  if (!hours || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return false;
  return eventDate <= nyDay(new Date(now.getTime() + hours * 3_600_000)) && eventDate >= nyDay(now);
}

/** The extra texts for one new paid booking. The Owner's own "New paid order" text is sent as today, elsewhere. */
export function bookingAlertTexts(
  s: Record<string, unknown>,
  input: { orderNumber: string; eventDate: string; dayWords: string; totalText: string; ownerPhone?: string | null; now: Date },
): { to: string; body: string }[] {
  const phones = bookingAlertPhones(s, input.ownerPhone);
  const hours = shortNoticeHours(s);
  const short = isShortNotice(input.eventDate, input.now, hours);
  const base = `New paid order #${input.orderNumber}: ${input.totalText} for ${input.dayWords}.`;
  const shortLine = `Short notice: order #${input.orderNumber} is for ${input.dayWords}, within ${hours} hours.`;
  const out = phones.map((p) => ({ to: p, body: short ? `${base} ${shortLine}` : base }));
  const owner = input.ownerPhone ? toE164(input.ownerPhone) : null;
  if (short && owner) out.push({ to: owner, body: shortLine });
  return out;
}
