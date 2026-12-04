/**
 * Main proof 3 (Dec 3, 2026; checklist A186, A187). Staff only; nothing here reaches customers.
 *
 * - Tax per line (taxPerLineOn, Off by default = not shown): Why This Price on the order page lists which lines are
 *   taxed and the part of the order's sales tax each one carries. The order's stored tax is shared out by each taxed
 *   line's amount; the last taxed line takes the cent or two of rounding, so the lines always add up to the stored tax.
 * - Prices with or without tax (priceTaxDisplay, "added" by default = today: prices are shown before tax and the tax is
 *   added on its own line): "included" works out the price with the tax in it, for staff screens that show a price
 *   with the tax included (the Catalog's price check). Customer pages do not use it: showing prices with tax to
 *   customers is customer-facing wording and waits for Abraham.
 */
import { taxOn } from "@/lib/pricing";

export const taxPerLineOn = (s: Record<string, unknown> | null | undefined) => s?.taxPerLineOn === true || s?.taxPerLineOn === "true";
export const priceTaxIncluded = (s: Record<string, unknown> | null | undefined) => s?.priceTaxDisplay === "included";

export type TaxLine = { label: string; cents: number; taxed: boolean };

/** Each line's share of the order's sales tax (0 for a line that is not taxed); the shares add up to `taxCents`. */
export function taxPerLine(lines: TaxLine[], taxCents: number): { label: string; taxed: boolean; taxCents: number }[] {
  const taxedTotal = lines.filter((l) => l.taxed && l.cents > 0).reduce((n, l) => n + l.cents, 0);
  const out = lines.map((l) => ({ label: l.label, taxed: l.taxed && l.cents > 0, taxCents: 0 }));
  if (!taxedTotal || !taxCents) return out;
  let given = 0;
  const lastTaxed = out.map((l) => l.taxed).lastIndexOf(true);
  lines.forEach((l, i) => {
    if (!out[i].taxed) return;
    const share = i === lastTaxed ? taxCents - given : Math.round((taxCents * l.cents) / taxedTotal);
    out[i].taxCents = share;
    given += share;
  });
  return out;
}

/** A price as shown: before tax (today) or with the tax in it ("included"). */
export function shownPriceCents(cents: number, taxPercent: string, s: Record<string, unknown>): number {
  return priceTaxIncluded(s) ? cents + taxOn(cents, taxPercent) : cents;
}
