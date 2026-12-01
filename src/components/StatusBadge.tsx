import type { OrderStatus } from "@/lib/db/schema";
import { word } from "@/lib/customer-words";

/** Shared status colors (the names are the defaults; the shown name comes from Settings > Wording, Order status names). */
/** Shared status colors: Scheduled = light blue, Pending / in progress = yellow, Done = navy. */
const MAP: Record<OrderStatus, [string, string]> = {
  HOLD: ["On hold · in call", "badge-pending"],
  PENDING_PAYMENT: ["Awaiting payment", "badge-pending"],
  CONFIRMED: ["Confirmed", "badge-scheduled"],
  DELIVERED: ["Delivered", "badge-done"],
  PICKED_UP: ["Picked up", "badge-done"],
  CANCELLED: ["Cancelled", "badge-muted line-through"],
  NEEDS_ATTENTION: ["Needs staff attention", "badge-pending"],
  ON_HOLD: ["On hold", "badge-pending"],
  HOLD_EXPIRED: ["Hold expired", "badge-muted"],
};

/**
 * Hark for Abraham, Nov 30, 2026, 10:21 PM ET: an order waiting for payment that already has money on it shows
 * "Partly paid" (pass paidCents), never "Awaiting payment"; a paid order is Confirmed.
 */
export function StatusBadge({ status, paidCents }: { status: OrderStatus; paidCents?: number | null }) {
  const [, cls] = MAP[status] ?? [status, ""];
  if (status === "PENDING_PAYMENT" && (paidCents ?? 0) > 0) return <span className={`badge ${cls}`} data-partly-paid>Partly paid</span>;
  return <span className={`badge ${cls}`}>{statusName(status)}</span>;
}

/** The status name in the Owner's words (Settings > Wording; call loadWords() on the page first). */
export function statusName(status: string): string {
  return status in MAP ? word(`status.${status}`) : status;
}

/** STATUS_LABEL[status]: the same name, read fresh each time (so a changed name shows at once). */
export const STATUS_LABEL = Object.defineProperties({} as Record<OrderStatus, string>, Object.fromEntries(Object.keys(MAP).map((k) => [k, { enumerable: true, get: () => statusName(k) }])));
