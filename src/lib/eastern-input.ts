import { easternToDate } from "@/lib/sola-phonepay";

/**
 * A date and time typed in the Eastern time zone ("2026-11-20T09:30") to a moment; null when empty or not valid.
 * Deep check Nov 30 W: the S50 way (easternToDate), right on clock-change days too (the Inbox's own copy used the
 * offset of the wrong moment: 5:00 AM on Mar 14, 2027 became 6:00 AM, on Nov 7, 2027 4:00 AM).
 */
export function easternInput(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = easternToDate(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
