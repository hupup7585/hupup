/**
 * New plan WF-30 (Main's plan, Website-First p7 §6 and CR p9, Dec 3, 2026; Abraham's rules Dec 3, 2026, 1:39 PM ET):
 * delivery rule types that need no paid map service. Off by default (deliveryRulesOn): then the delivery price is
 * exactly as today (the delivery map zone, the item rules in delivery-flat.ts, the free backups when the map service
 * does not answer, and no price for an address outside every zone or not found).
 *
 * With the switch on, the Owner's rules (deliveryRules), one per line, are checked first, in the order written; the
 * first rule that fits gives the booking's whole delivery charge, exactly as set:
 *     ZIP 10950: $12
 *     Town Harriman: $18.50
 * - ZIP: the ZIP at the end of the address (a 5-digit house number never counts).
 * - Town: the town's name anywhere in the address (the same matching as the town lists in Delivery settings).
 * - Distance (for example "Distance 0-5 miles: $10"): a placeholder that stays disabled. It needs the driving or
 *   straight-line distance from a map service; the free services the app uses (Census, OpenStreetMap) only place an
 *   address, so a distance rule would need Google Maps (Distance Matrix or Routes: about $5 per 1,000 requests after
 *   Google's free monthly allowance, a paid billing account needed). Paid services are never turned on: a distance
 *   line is refused when the rules are saved, and deliveryDistanceBandsOn is locked off.
 *
 * An address that fits no rule: with deliveryRulesOnly off (the default), today's map and zone steps price it as
 * before; with it on, it gets no automatic price, the same as an address outside every zone today (staff price it by
 * hand or ask for another address). Every channel (phone, website, New Booking, in-person sales and saved orders) gets
 * its quote from deliveryQuote and its charge from bookingDeliveryCents, so they all follow the same rules.
 */

import { isMileLine, mileLineProblem } from "@/lib/delivery-miles";

export type DeliveryRule ={ type: "zip" | "town"; match: string; cents: number; label: string; /** Main proof 3: its line, for the rule order (delivery-miles.ts) */ line?: number };

const yes = (v: unknown) => v === true || v === "true" || v === "on" || v === 1 || v === "1";
export const deliveryRulesOn = (s: Record<string, unknown> | null | undefined): boolean => yes(s?.deliveryRulesOn);
export const deliveryRulesOnly = (s: Record<string, unknown> | null | undefined): boolean => yes(s?.deliveryRulesOnly);

/** "$12", "12", "12.5", "$1,012.50" -> cents; null when not a money amount from $0 to $1,000. */
function dollars(v: string): number | null {
  const t = v.replace(/[$,\s]/g, "");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null;
  const [i, f = ""] = t.split(".");
  const c = Number(i) * 100 + Number((f + "00").slice(0, 2));
  return c <= 100_000 ? c : null;
}

const LINE = /^\s*(zip|town|distance)\s+(.+?)\s*:\s*(.+?)\s*$/i;

/** The Owner's rules (lines that do not read as a ZIP or town rule are left out; the save check refuses them). */
export function parseDeliveryRules(raw: unknown): DeliveryRule[] {
  const out: DeliveryRule[] = [];
  for (const [i, line] of String(raw ?? "").replace(/\r/g, "").split("\n").entries()) {
    const m = LINE.exec(line);
    if (!m) continue;
    const type = m[1].toLowerCase();
    const cents = dollars(m[3]);
    if (cents === null || type === "distance") continue;
    if (type === "zip" && !/^\d{5}$/.test(m[2])) continue;
    out.push({ type: type as "zip" | "town", match: m[2], cents, label: type === "zip" ? `ZIP ${m[2]}` : m[2], line: i });
  }
  return out;
}

/** The check for the rules on All Settings (null = fine). */
export function deliveryRulesProblem(v: string): string | null {
  const text = String(v ?? "");
  if (text.length > 5000) return "Up to 5000 characters.";
  if (/[<>]/.test(text)) return "Plain words only: no < or > signs.";
  for (const line of text.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    // Main proof 3: State, Miles, Per mile and Max miles lines (src/lib/delivery-miles.ts)
    if (isMileLine(line)) {
      const p = mileLineProblem(line);
      if (p) return p;
      continue;
    }
    const m = LINE.exec(line);
    const show = `"${line.trim().slice(0, 40)}"`;
    if (!m) return `${show}: write each rule as ZIP or Town, the ZIP or town name, a colon, then the price (for example ZIP 10950: $12).`;
    if (m[1].toLowerCase() === "distance") return `${show}: distance rules need a paid map service and are not available. Use ZIP or town rules.`;
    if (m[1].toLowerCase() === "zip" && !/^\d{5}$/.test(m[2])) return `${show}: a ZIP has exactly 5 digits.`;
    if (dollars(m[3]) === null) return `${show}: the price should be an amount from $0 to $1,000 (for example $12 or $12.50).`;
  }
  return null;
}

/** The ZIP at the end of an address ("..., Monroe, NY 10950" or "10950-1234", optionally then USA); null = none. */
export function zipOf(address: string): string | null {
  const m = /\b(\d{5})(?:-\d{4})?\s*(?:,?\s*(?:usa|us|united states))?\s*$/i.exec(address.trim());
  return m ? m[1] : null;
}

const norm = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** The first rule that fits this address (null = none). */
export function ruleFor(address: string | null | undefined, rules: DeliveryRule[]): DeliveryRule | null {
  if (!address?.trim()) return null;
  const zip = zipOf(address);
  const a = norm(address);
  for (const r of rules) {
    if (r.type === "zip" && zip === r.match) return r;
    if (r.type === "town" && norm(r.match).trim() && a.includes(norm(r.match))) return r;
  }
  return null;
}

/**
 * Distance bands (placeholder, disabled). Paid map service needed; the cost is listed in the header above and in the
 * explanation of deliveryDistanceBandsOn. Always null: no distance price is ever worked out.
 */
export function distanceBandCents(): null {
  return null;
}
