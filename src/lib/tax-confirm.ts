/**
 * New plan WF-6-10 (Website-First p.7: "tax default must be confirmed", Dec 3, 2026). The Owner records who confirmed
 * the sales tax rate and when (for example after checking with the accountant). While the switch taxConfirmOn is on, the
 * Sales Tax box shows a warning until the current rate is confirmed; a changed rate needs confirming again. Admin only;
 * the rate itself and every total stay exactly as they are.
 */
export type TaxConfirmation = { percent: string; by: string; day: string; checkedWith: string };

export function parseTaxConfirmation(v: unknown): TaxConfirmation | null {
  try {
    const o = typeof v === "string" && v.trim() ? JSON.parse(v) : null;
    if (o && typeof o.percent === "string" && typeof o.day === "string") return { percent: o.percent, by: String(o.by ?? ""), day: o.day, checkedWith: String(o.checkedWith ?? "") };
  } catch {
    /* not confirmed */
  }
  return null;
}

/** Confirmed = a confirmation for exactly the rate in use now. */
export function taxRateConfirmed(current: string, c: TaxConfirmation | null): boolean {
  return Boolean(c && Number(c.percent) === Number(current));
}
