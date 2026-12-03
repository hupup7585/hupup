import type { Settings } from "@/lib/settings";
import { taxPercentFor } from "@/lib/fees-tax";
import { taxedDelivery } from "@/lib/y-options";

/**
 * Checkout pricing (Abram, 2026-11-05):
 *  - Delivery: $10 inside Kiryas Joel, $15 in the surrounding (Orange County) towns. Anything else is outside the
 *    delivery area: checkout stops and asks for an in-area address.
 *  - Sales tax: the delivery county's rate on the whole order including delivery. Orange County only (8.125%).
 *  - The payment link charges items + delivery + tax.
 * All values come from admin-editable settings.
 */

export type Zone = "kj" | "area" | "outside";

export type Totals = { subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number; taxPercent: string; zone: string };

function places(list: string): string[] {
  return list
    .split(/\n|,/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

function normalize(s: string): string {
  return ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/** Which delivery zone an address is in, by town name (Kiryas Joel first, since it shares ZIP 10950 with Monroe). */
export function deliveryZone(address: string | null | undefined, s: Pick<Settings, "zoneKjPlaces" | "zoneAreaPlaces">): Zone {
  if (!address?.trim()) return "outside";
  const a = normalize(address);
  const has = (p: string) => a.includes(normalize(p));
  if (places(s.zoneKjPlaces).some(has)) return "kj";
  if (places(s.zoneAreaPlaces).some(has)) return "area";
  return "outside";
}

/** Tax in cents on an amount, with a percent like "8.125" (exact decimal math, rounded half up to the cent). */
export function taxOn(amountCents: number, percent: string): number {
  const [whole, frac = ""] = percent.trim().split(".");
  const scale = 10 ** frac.length;
  const rate = Number(whole) * scale + Number(frac || 0); // percent × scale
  return Math.round((amountCents * rate) / (100 * scale));
}

export function computeTotals(subtotalCents: number, zone: Zone, s: Pick<Settings, "deliveryFeeKjCents" | "deliveryFeeAreaCents" | "salesTaxPercent">): Totals | null {
  if (zone === "outside") return null;
  const deliveryFeeCents = Number(zone === "kj" ? s.deliveryFeeKjCents : s.deliveryFeeAreaCents) || 0;
  const taxCents = taxOn(subtotalCents + deliveryFeeCents, s.salesTaxPercent);
  return { subtotalCents, deliveryFeeCents, taxCents, totalCents: subtotalCents + deliveryFeeCents + taxCents, taxPercent: s.salesTaxPercent, zone };
}

/** Item 51: settings with the per-zone tax rates (General settings > Fees and Tax). */
type TaxSettings = Pick<Settings, "salesTaxPercent"> & { taxRatesByZone?: unknown };

/** Totals with a known delivery fee (from the price map, or quoted by staff). */
export function totalsWithFee(subtotalCents: number, zone: string, deliveryFeeCents: number, s: TaxSettings, address?: string | null, untaxedCents = 0): Totals {
  // the delivery zone's own rate when the Owner set one, else the business-wide rate (as before); B-09: the county's
  // rate when that switch is on and the address is known
  const pct = taxPercentFor(zone, s, address);
  // Payments decision Y20: delivery untaxed only with the Owner's switch (off = taxed, as today)
  // Books B4: catalog items the Owner listed as untaxed (blank list = 0, every item taxed as today)
  const taxCents = taxOn(subtotalCents - untaxedCents + taxedDelivery(deliveryFeeCents, s as unknown as Record<string, unknown>), pct);
  return { subtotalCents, deliveryFeeCents, taxCents, totalCents: subtotalCents + deliveryFeeCents + taxCents, taxPercent: pct, zone };
}

/** Items + delivery (by the price map) + tax. Null = no price: outside every zone (we don't deliver there) or not found (ask for the address again). Never set by hand. */
export async function priceOrder(subtotalCents: number, address: string | null | undefined, s: Settings, fetcher?: typeof fetch, deliveryDate?: string): Promise<Totals | null> {
  const { deliveryQuote } = await import("@/lib/delivery-areas");
  // The free delivery promo counts by the delivery date (Abraham, Nov 17, 2026)
  const q = await deliveryQuote(address, s, fetcher, deliveryDate ?? new Date());
  return q.ok ? totalsWithFee(subtotalCents, q.zone, q.feeCents, s, address) : null;
}

/**
 * Payments deep check (Dec 2, 2026) item 12: sales tax on a booking of several days is rounded per day (today) or once
 * for the whole booking (Admin taxRounding "perBooking"): then the last day takes the cent or two of difference, so the
 * days add up to the tax on the booking's whole taxable amount. Days with different tax rates stay per day.
 */
export function taxRoundingOf(s: Record<string, unknown>): "perDay" | "perBooking" {
  return s.taxRounding === "perBooking" ? "perBooking" : "perDay";
}

export function roundTaxPerBooking<T extends { subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number; taxPercent: string }>(days: T[], s?: Record<string, unknown>): T[] {
  if (days.length < 2 || new Set(days.map((d) => d.taxPercent)).size !== 1) return days;
  const whole = taxOn(days.reduce((n, d) => n + d.subtotalCents + taxedDelivery(d.deliveryFeeCents, s), 0), days[0].taxPercent);
  const diff = whole - days.reduce((n, d) => n + d.taxCents, 0);
  if (!diff) return days;
  const out = days.slice();
  const last = out[out.length - 1];
  out[out.length - 1] = { ...last, taxCents: last.taxCents + diff, totalCents: last.totalCents + diff };
  return out;
}
