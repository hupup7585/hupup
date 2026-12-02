/**
 * Quote mode next to the plain calculator (Abraham, Dec 1, 2026, 4:08 PM ET: "And I can just calculate items and custom
 * amounts with tax, without sales tax."). Catalog items at today's Admin prices (rentals are always taxed, as on an
 * order), the Owner's services from Admin > Services (Setup included) with their own taxable choice, and custom amounts
 * (taxable yes or no). One sales tax on everything taxable, at the Admin tax rate, the same way an order is taxed.
 * It is only arithmetic: it saves nothing, makes no order and charges nothing.
 */
/**
 * The same sales tax sum as an order (taxOn in src/lib/pricing.ts, kept here because this runs in the browser and that
 * file is server only; a test checks the two agree).
 */
export function taxOn(amountCents: number, percent: string): number {
  const [whole, frac = ""] = percent.trim().split(".");
  const scale = 10 ** frac.length;
  const rate = Number(whole) * scale + Number(frac || 0);
  return Math.round((amountCents * rate) / (100 * scale));
}

export type QuoteLine = { key: string; name: string; unitCents: number; qty: number; taxable: boolean; custom?: boolean };
export type QuoteTotals = { subtotalCents: number; taxableCents: number; taxCents: number; totalWithTaxCents: number; totalWithoutTaxCents: number; taxOff: boolean };

export function quoteTotals(lines: QuoteLine[], taxPercent: string, taxOff: boolean): QuoteTotals {
  const live = lines.filter((l) => l.qty > 0);
  const subtotalCents = live.reduce((t, l) => t + l.unitCents * l.qty, 0);
  const taxableCents = live.filter((l) => l.taxable).reduce((t, l) => t + l.unitCents * l.qty, 0);
  const taxCents = taxOff ? 0 : taxOn(taxableCents, taxPercent || "0");
  return { subtotalCents, taxableCents, taxCents, totalWithTaxCents: subtotalCents + taxCents, totalWithoutTaxCents: subtotalCents, taxOff };
}

/** "$1,234.50" (negative amounts are not allowed, so no sign) */
export const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A typed amount ("50", "$1,250.5") → cents, or null when it is not a money amount above $0 (up to $1,000,000). */
export function amountToCents(s: string): number | null {
  const t = String(s ?? "").replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
  const [i, f = ""] = t.split(".");
  const c = Number(i || "0") * 100 + Number((f + "00").slice(0, 2));
  return c > 0 && c <= 100_000_000 ? c : null;
}

/** Adds a catalog item or service: one more of it when it is already on the quote. */
export function addLine(lines: QuoteLine[], add: Omit<QuoteLine, "qty">, qty = 1): QuoteLine[] {
  const n = Math.max(1, Math.min(999, Math.floor(qty) || 1));
  const at = lines.findIndex((l) => l.key === add.key && !add.custom);
  if (at >= 0) return lines.map((l, i) => (i === at ? { ...l, qty: Math.min(999, l.qty + n) } : l));
  return [...lines, { ...add, qty: n }];
}

/** Sets a line's quantity (0 or less takes the line off). */
export function setQty(lines: QuoteLine[], key: string, qty: number): QuoteLine[] {
  const n = Math.min(999, Math.floor(qty) || 0);
  return n <= 0 ? lines.filter((l) => l.key !== key) : lines.map((l) => (l.key === key ? { ...l, qty: n } : l));
}
