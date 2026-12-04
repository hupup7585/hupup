import { countyFor, countyListFor } from "@/lib/county-towns";

/**
 * Fees and tax (new plan item 51, Abraham, Dec 2, 2026, 1:34 AM ET): General settings > Fees and Tax.
 *  - The free delivery promo's price per zone (it was fixed in code: Kiryas Joel free, nearby towns $10, no promo
 *    anywhere else).
 *  - Sales tax per delivery zone (a zone on the delivery map; blank = the business-wide rate).
 *  - Added fees (late pickup, setup, cancellation, holiday ...): a list with amount, when it applies, taxed or not, and
 *    whether the phone says it. Charging a fee by itself, offering it on the order page and saying it on the phone
 *    need new customer-facing words and other sections' screens, so each one is saved as "Needs Claude to connect";
 *    staff keep adding such a charge to an order as a service, as today.
 * With nothing changed, every price and tax is exactly as before.
 */
export type PromoPrices = { deliveryPromoKjCents?: unknown; deliveryPromoAreaCents?: unknown; deliveryPromoOutsideCents?: unknown };
const DEFAULT_PROMO = { local: 0, area: 1000 } as const;

/** The promo price for a zone kind, or null when the promo does not cover it (anywhere else, unless the Owner sets one). */
export function promoCents(kind: "local" | "area" | "outside", s: PromoPrices): number | null {
  const raw = kind === "local" ? s.deliveryPromoKjCents : kind === "area" ? s.deliveryPromoAreaCents : s.deliveryPromoOutsideCents;
  const t = raw === undefined || raw === null ? "" : String(raw).trim();
  if (t !== "" && /^\d+$/.test(t) && Number(t) <= 1_000_000) return Number(t);
  return kind === "outside" ? null : DEFAULT_PROMO[kind];
}

export type ZoneRate = { zone: string; percent: string };
const PERCENT = /^\d{1,2}(\.\d{1,4})?$/;

/** The Owner's per-zone tax rates (JSON list; anything odd is left out). */
export function parseTaxRates(raw: unknown): ZoneRate[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: ZoneRate[] = [];
  for (const x of v) {
    const zone = String((x as ZoneRate)?.zone ?? "").trim();
    const percent = String((x as ZoneRate)?.percent ?? "").trim();
    if (zone && PERCENT.test(percent) && Number(percent) <= 25 && !out.some((r) => r.zone.toLowerCase() === zone.toLowerCase())) out.push({ zone, percent });
  }
  return out;
}

/**
 * Payments audit (Dec 2, 2026): zone names an order can get besides the areas drawn on the map (delivery-areas.ts:
 * outside every drawn area, or the plain zones when no map is set). Offered in the tax-rate list so each can have a rate.
 */
export const BUILT_IN_ZONES = ["Kiryas Joel", "Nearby towns", "Anywhere else in Orange County"];

/** Zones with a rate that no order can get any more (renamed or removed on the map): shown as a warning. */
export function orphanTaxZones(rates: { zone: string }[], mapZones: string[]): string[] {
  const known = new Set([...mapZones, ...BUILT_IN_ZONES].map((z) => z.trim().toLowerCase()));
  return rates.map((r) => r.zone).filter((z) => !known.has(z.trim().toLowerCase()));
}

/**
 * The sales tax percent for an order in this delivery zone: the zone's own rate, else the business-wide rate.
 * Books deep check B-09 (Dec 3, 2026): with "Charge sales tax by the delivery county" on (Off to start), an order with
 * no zone rate pays its delivery county's rate (the Owner's list, Bookkeeping, Settings, Books Options), found from the
 * address the same way the books find the county; a county not on the list keeps the business-wide rate.
 */
export function taxPercentFor(zone: string | null | undefined, s: { salesTaxPercent: string; taxRatesByZone?: unknown; salesTaxByCounty?: unknown; salesTaxCountyRates?: unknown; booksCountyTowns?: unknown; booksCountyTownsAll?: unknown; taxBasis?: unknown }, address?: string | null): string {
  // Main proof 3 (checklist A179; setting taxBasis, "destination" by default = today: the event address's zone or
  // county rate): "origin" charges the business's own rate (the warehouse's) on every booking
  if (s.taxBasis === "origin") return s.salesTaxPercent;
  if (zone && s.taxRatesByZone !== undefined) {
    // payments audit: with no delivery map, orders carry the plain codes; they use the built-in zones' rates
    const rates = parseTaxRates(s.taxRatesByZone);
    const find = (z: string) => rates.find((r) => r.zone.toLowerCase() === z.trim().toLowerCase());
    const alias = ({ kj: "Kiryas Joel", area: "Nearby towns" } as Record<string, string>)[zone.trim()];
    const hit = find(zone) ?? (alias ? find(alias) : undefined);
    if (hit) return hit.percent;
  }
  if (address && String(s.salesTaxByCounty ?? "") === "on") {
    const county = countyFor(address, countyListFor(s as Record<string, unknown>));
    const rate = (parseCountyRates(s.salesTaxCountyRates) ?? []).find((r) => r.county.toLowerCase() === county.toLowerCase());
    if (rate) return rate.percent;
  }
  return s.salesTaxPercent;
}

/** "Rockland: 8.375: 4331" per line (county, percent, the NY reporting code if wanted); null when a line is wrong. */
export function parseCountyRates(raw: unknown): { county: string; percent: string; code: string }[] | null {
  const out: { county: string; percent: string; code: string }[] = [];
  for (const line of String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z][A-Za-z .'-]{1,29})\s*:\s*(\d{1,2}(?:\.\d{1,4})?)\s*(?::\s*([A-Za-z0-9 -]{0,20}))?$/.exec(line);
    if (!m || Number(m[2]) > 20) return null;
    out.push({ county: m[1].trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), percent: m[2], code: (m[3] ?? "").trim() });
  }
  return out.length > 20 ? null : out;
}

export type FeeWhen = "manual" | "every_order" | "dates";
export const FEE_WHEN: FeeWhen[] = ["manual", "every_order", "dates"];
export const FEE_WHEN_LABEL: Record<FeeWhen, string> = { manual: "Added by Staff on an Order", every_order: "Every Order", dates: "Bookings Between Two Dates" };
export type AddedFee = { id: string; name: string; on: boolean; amountCents: number; when: FeeWhen; start: string; end: string; taxed: boolean; onPhone: boolean };
export const FEE_PENDING = "Needs Claude to connect";
/**
 * Item 51, connected Dec 2, 2026 (Admin's 5a9e43ad): a fee "Added by Staff on an Order" that is on is listed under
 * Added Fees in the order page's Add Service list (its name, amount and taxed choice); nothing is charged by itself.
 * Every Order and Between Two Dates fees still wait as FEE_PENDING (new customer words and other screens).
 */
export const FEE_MANUAL_CONNECTED = "On the Order Page: Add Service";
export const FEE_AUTO_OFF = "Automatic Off: Staff Add It on the Order";
/** PA-23: the fees staff can add on the order page: "Added by Staff on an Order", and with "off" the automatic ones too. */
export const staffFees = (list: AddedFee[], automatic: string = "waiting") => list.filter((f) => f.on && (f.when === "manual" || automatic === "off"));
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseFees(raw: unknown): AddedFee[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((x, i) => {
      const r = (x ?? {}) as Record<string, unknown>;
      const name = String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!name) return null;
      const amount = Math.round(Number(r.amountCents));
      return {
        id: String(r.id ?? `f${i + 1}`).slice(0, 40),
        name,
        on: r.on === true,
        amountCents: Number.isFinite(amount) && amount >= 0 ? amount : 0,
        when: FEE_WHEN.includes(r.when as FeeWhen) ? (r.when as FeeWhen) : "manual",
        start: ISO.test(String(r.start ?? "")) ? String(r.start) : "",
        end: ISO.test(String(r.end ?? "")) ? String(r.end) : "",
        taxed: r.taxed !== false,
        onPhone: r.onPhone === true,
      } satisfies AddedFee;
    })
    .filter((x): x is AddedFee => Boolean(x))
    .slice(0, 50);
}

/** One fee from the Admin form; the fee or plain problems. */
export function feeFromForm(get: (k: string) => string, id: string): { fee: AddedFee } | { errors: string[] } {
  const errors: string[] = [];
  const name = get("name").replace(/\s+/g, " ").trim();
  if (!name) errors.push("Give the fee a name");
  if (name.length > 80) errors.push("Keep the name to 80 characters or fewer");
  const t = get("amount").replace(/[$,\s]/g, "");
  const amountCents = /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
  if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > 1_000_000) errors.push("Amount: a dollar amount like 25 or 25.00");
  const when = (FEE_WHEN.includes(get("when") as FeeWhen) ? get("when") : "manual") as FeeWhen;
  const start = get("start").trim();
  const end = get("end").trim();
  if (when === "dates" && (!ISO.test(start) || !ISO.test(end))) errors.push("Between two dates: pick the start and end dates");
  if (when === "dates" && ISO.test(start) && ISO.test(end) && end < start) errors.push("The end date is before the start date");
  const fee: AddedFee = { id, name: name.slice(0, 80), on: get("on") === "on", amountCents: Number.isFinite(amountCents) ? amountCents : 0, when, start: when === "dates" ? start : "", end: when === "dates" ? end : "", taxed: get("taxed") !== "no", onPhone: get("onPhone") === "yes" };
  return errors.length ? { errors } : { fee };
}

/** The fee in one plain line (Admin only). */
export function describeFee(f: AddedFee): string {
  const when = f.when === "dates" ? `bookings from ${f.start} to ${f.end}` : f.when === "every_order" ? "every order" : "added by staff on an order";
  return `$${(f.amountCents / 100).toFixed(2)}, ${when}, ${f.taxed ? "taxed" : "not taxed"}, ${f.onPhone ? "said on the phone" : "not said on the phone"}.`;
}

/** Every setting the Fees and Tax section saves (its Undo covers these). */
export const FEES_PAGE_KEYS = ["deliveryPromoKjCents", "deliveryPromoAreaCents", "deliveryPromoOutsideCents", "taxRatesByZone", "addedFees", "salesTaxPercent"];

/**
 * Deep check A-22 (Abraham, Dec 2, 2026, 8:40 PM ET): the fees marked "Every Order" or "Bookings Between Two Dates"
 * are added to a new booking by themselves, as a service line with the fee's own name, amount and taxed choice, only
 * while the Owner's switch autoFeesOn is on (Off = today: such fees are saved and never added). Staff can still remove
 * one from an order like any service. Nothing is charged by itself: it only raises the amount due.
 */
export function autoFeesFor(fees: AddedFee[], eventDate: string): AddedFee[] {
  return fees.filter((f) => f.on && f.amountCents > 0 && (f.when === "every_order" || (f.when === "dates" && f.start && f.end && f.start <= eventDate && eventDate <= f.end)));
}

/** Deep check A-22/A-27: where a fee stands. Saying it on the phone still waits (it needs phone words Abraham approves). */
export function feeStatus(f: Pick<AddedFee, "when" | "on">, mode: boolean | string = false): { connected: boolean; label: string } {
  if (f.when === "manual") return { connected: true, label: f.on ? FEE_MANUAL_CONNECTED : `${FEE_MANUAL_CONNECTED} (Off)` };
  // Admin A-22 (autoFeesOn): added to new bookings by themselves
  if (mode === true || mode === "true") return { connected: true, label: "Added to New Bookings" };
  // Payments PA-23 (addedFeesAutomatic "off"): never charged by themselves; staff add them on the order
  if (mode === "off") return { connected: true, label: f.on ? FEE_AUTO_OFF : `${FEE_AUTO_OFF} (Off)` };
  return { connected: false, label: "Waiting: Automatic Added Fees Is Off" };
}
export const isAutoFeesOn = (st: Record<string, unknown> | null | undefined) => st?.autoFeesOn === true || st?.autoFeesOn === "true";
/** The automatic fees a new booking on this day gets: none while the switch is off (as today). */
export function autoFeesForBooking(st: Record<string, unknown>, eventDate: string): AddedFee[] {
  return isAutoFeesOn(st) ? autoFeesFor(parseFees(st.addedFees), eventDate) : [];
}
