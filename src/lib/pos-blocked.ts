/**
 * Book It fix (Abraham, Dec 2, 2026, 9:35 AM ET): why New booking's Book It (or Edit order's Save Changes) cannot be
 * pressed, as one short staff-only line, or null when it can. The live total loading is never a reason: the server
 * prices the order again when it is saved.
 */
export function posBlockedReason(s: { date: string | null | undefined; itemCount: number; checkOk: boolean; addressProblem: boolean; termsMissing: boolean }): string | null {
  if (!s.date) return "Choose a date.";
  if (!s.itemCount) return "Choose at least one item.";
  if (!s.checkOk) return "This date cannot be booked (see the note at the date).";
  if (s.addressProblem) return "The address cannot be priced yet (see the note at the total).";
  if (s.termsMissing) return "Choose how the customer accepted the Terms.";
  return null;
}
