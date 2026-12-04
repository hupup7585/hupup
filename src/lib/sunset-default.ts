import { zmanim } from "@/lib/hup-calendar/zmanim";
import { placeFrom } from "@/lib/business-location";
import { clockText } from "@/lib/event-details";

/**
 * New plan A306 (Abraham's list, Dec 3, 2026, 2:52 PM ET): a default time at sunset. While sunsetDefaultOn is on (Off =
 * today), the order page's Event Details shows the sunset time on the event day at the business location, and an empty
 * Arrive By starts filled with sunset less sunsetLeadMinutes (staff can change it; nothing is saved until they press Save).
 * Staff only; never in customer messages.
 */
type St = Record<string, unknown> | null | undefined;
export const sunsetDefaultOn = (st: St) => st?.sunsetDefaultOn === true;

/** Minutes after midnight, New York time, of sunset on that date (null if the date is not a real date). */
export function sunsetMinutes(iso: string, st: St): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const at = zmanim(iso, placeFrom(st as never)).sunset();
  if (Number.isNaN(at.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === "hour")?.value);
  const m = Number(parts.find((p) => p.type === "minute")?.value);
  return h * 60 + m;
}

export function sunsetText(iso: string, st: St): string | null {
  const m = sunsetMinutes(iso, st);
  return m === null ? null : clockText(m);
}

/** The Arrive By to start with: sunset less the lead time (0 to 240 minutes), or null while the switch is off. */
export function sunsetArriveBy(iso: string, st: St): string | null {
  if (!sunsetDefaultOn(st)) return null;
  const m = sunsetMinutes(iso, st);
  if (m === null) return null;
  const lead = Math.min(240, Math.max(0, Math.round(Number(st?.sunsetLeadMinutes ?? 0)) || 0));
  return clockText(Math.max(0, m - lead));
}
