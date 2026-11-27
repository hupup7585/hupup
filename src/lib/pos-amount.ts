/**
 * New booking, "Amount received" (deep check 09:00 P27, Nov 27, 2026). For cash or check the box is filled in with the
 * booking total, and follows the total while the live quote catches up (address, quantities). Once staff typed an
 * amount themselves (a deposit), a later quote never overwrites it. Another payment method: the box is left alone.
 * Returns the value to put in the box, or null to leave it as it is.
 */
export function amountPrefill(payment: string, typedByStaff: boolean, quotedTotalCents: number | null, itemsTotalCents: number): string | null {
  if (payment !== "cash" && payment !== "check") return null;
  if (typedByStaff) return null;
  return ((quotedTotalCents ?? itemsTotalCents) / 100).toFixed(2);
}
