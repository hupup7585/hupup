/**
 * Item 46 (new plan, Abraham, Dec 2, 2026): a deposit confirms the order; the rest is due by a chosen day.
 *  - depositOn: "no" (as today: an order is confirmed when it is paid as today) or "yes".
 *  - depositKind: "percent" or "amount"; depositValue: the percent (1 to 100) or the amount in cents.
 *  - depositBalanceDaysBefore: the rest is due this many days before the delivery day (0 = on the day).
 * Payments reads these in the payment path once Claude connects it (DEPOSIT_CONNECTED); until then nothing changes.
 * The amount is never more than the order total and never less than one cent.
 */
export const DEPOSIT_CONNECTED = false;
type St = Record<string, unknown> | null | undefined;
export type DepositRule = { on: boolean; kind: "percent" | "amount"; value: number; balanceDaysBefore: number };

export function depositRule(st: St): DepositRule {
  const on = String(st?.depositOn ?? "no") === "yes";
  const kind = String(st?.depositKind ?? "percent") === "amount" ? "amount" : "percent";
  const raw = Number(String(st?.depositValue ?? "").trim());
  const value = Number.isInteger(raw) && raw > 0 ? (kind === "percent" ? Math.min(100, raw) : Math.min(100_000_00, raw)) : kind === "percent" ? 50 : 50_00;
  const d = Number(String(st?.depositBalanceDaysBefore ?? "0").trim());
  return { on, kind, value, balanceDaysBefore: Number.isInteger(d) && d >= 0 && d <= 60 ? d : 0 };
}

/** The deposit for an order total (cents), or null when deposits are off (pay as today). */
export function depositFor(totalCents: number, st: St): number | null {
  const r = depositRule(st);
  if (!r.on || totalCents <= 0) return null;
  const cents = r.kind === "percent" ? Math.round((totalCents * r.value) / 100) : r.value;
  return Math.max(1, Math.min(totalCents, cents));
}

/** The day the rest is due (YYYY-MM-DD), from the delivery day. */
export function balanceDueDate(eventDate: string, st: St): string {
  const r = depositRule(st);
  return new Date(Date.parse(`${eventDate}T12:00:00Z`) - r.balanceDaysBefore * 86_400_000).toISOString().slice(0, 10);
}
