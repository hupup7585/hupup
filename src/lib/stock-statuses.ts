/**
 * Website-First p6 §5 / Complete Rental p7 §5.3 (WF-109, Main proof part 1, Dec 3, 2026): the document's stock
 * statuses, "available, held, reserved, preparing, out, returned pending inspection, cleaning, maintenance, damaged,
 * missing, retired".
 *
 * Today a unit is available, in maintenance, damaged, missing or unavailable (UNIT_STATUSES), and the rest comes from
 * its booking's order status. Two unit statuses were missing: Cleaning and Retired. They are offered on Equipment
 * Units only while the Owner's switch extraUnitStatusesOn is on (default Off = today's five). Like every status other
 * than Available, both keep the unit out of stock (units.ts counts Available units only); Retired is for a unit that
 * will never be rented again.
 *
 * `stockStatus()` names any unit's state in the document's words (staff only), from its unit status, the order it is
 * on that day and that order's delivery step. Nothing here changes stock or a booking.
 */
import { UNIT_STATUSES } from "@/lib/db/schema";

export const EXTRA_UNIT_STATUSES = ["cleaning", "retired"] as const;
export const EXTRA_UNIT_STATUS_LABEL: Record<(typeof EXTRA_UNIT_STATUSES)[number], string> = { cleaning: "Cleaning", retired: "Retired" };

export const extraUnitStatusesOn = (s: Record<string, unknown>) => s.extraUnitStatusesOn === true || s.extraUnitStatusesOn === "true";

/** The unit statuses staff may choose: today's five, plus Cleaning and Retired while the switch is on. */
export function allowedUnitStatuses(s: Record<string, unknown>): string[] {
  return extraUnitStatusesOn(s) ? [...UNIT_STATUSES, ...EXTRA_UNIT_STATUSES] : [...UNIT_STATUSES];
}

/** The document's words, in its order. */
export const STOCK_STATUSES = ["available", "held", "reserved", "preparing", "out", "returned pending inspection", "cleaning", "maintenance", "damaged", "missing", "retired"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number] | "unavailable";

export type StockStatusInput = {
  /** the unit's own status (equipment_units.status) */
  unitStatus: string;
  /** the order the unit is on that day, if any */
  order?: { status: string; paidCents?: number | null } | null;
  /** that order's latest delivery step (delivery_events stage), if any: accepted, loaded, out_for_delivery, arrived ... */
  deliveryStep?: string | null;
  /** picked up and waiting for Inspected (unit-care awaitingInspection, while inspectOnReturnOn is on) */
  awaitingInspection?: boolean;
};

/** One unit's state in the document's words. A unit out of service wins; then its booking; else available. */
export function stockStatus(x: StockStatusInput): StockStatus {
  const u = x.unitStatus;
  if (u === "cleaning" || u === "maintenance" || u === "damaged" || u === "missing" || u === "retired") return u;
  if (u === "unavailable") return "unavailable"; // today's own status, kept as it is
  if (x.awaitingInspection) return "returned pending inspection";
  const o = x.order;
  if (!o) return "available";
  if (o.status === "HOLD" || o.status === "ON_HOLD" || (o.status === "PENDING_PAYMENT" && !(Number(o.paidCents) > 0))) return "held";
  if (o.status === "DELIVERED") return "out";
  if (o.status === "CONFIRMED" || o.status === "NEEDS_ATTENTION" || o.status === "PENDING_PAYMENT") {
    const step = String(x.deliveryStep ?? "").toLowerCase();
    if (step === "accepted" || step === "loaded") return "preparing";
    if (step === "out_for_delivery" || step === "arrived") return "out";
    return "reserved";
  }
  return "available";
}
