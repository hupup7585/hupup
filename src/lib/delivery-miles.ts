/**
 * Main proof 3 (Dec 3, 2026; checklist A140-A143, A146): more delivery rule types, read with the ZIP and town rules
 * (deliveryRules, only while deliveryRulesOn is on; Off by default = today's map and zone prices):
 *
 *   State NY: $20                       an address in that state (A140)
 *   Miles 0-10: $15                     distance bands from the warehouse (A141)
 *   Per mile: $2   /   Per mile round trip: $2        a rate per mile, one way or there and back (A142)
 *   Max miles: 30                       no automatic price past that distance (A146)
 *
 * Distance rules need their own switch, deliveryMilesOn (Off), and the warehouse spot (warehouseLatLng, "41.34, -74.17").
 * The distance is the straight line from the warehouse to the house, placed by the free map services the app already
 * uses (US Census, then OpenStreetMap; never Google here), so it costs nothing. Driving distance would need a paid
 * service (Google Distance Matrix, about $5 per 1,000 requests after the free monthly allowance) and is not built.
 *
 * Which rule wins (A143, setting deliveryRuleOrder): "written" (the default, as the ZIP and town rules work today: the
 * first line that fits) or "zip-distance-state-mile" (the checklist's order: ZIP, then distance bands, then state, then
 * the per-mile rate; towns are checked with the ZIPs).
 */

export type MileRule =
  | { type: "state"; match: string; cents: number; label: string; line: number }
  | { type: "miles"; from: number; to: number; cents: number; label: string; line: number }
  | { type: "perMile"; cents: number; roundTrip: boolean; label: string; line: number }
  | { type: "maxMiles"; miles: number; label: string; line: number };

function dollars(v: string): number | null {
  const t = v.replace(/[$,\s]/g, "");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c <= 100_000 ? c : null;
}

const STATE = /^\s*state\s+([a-z]{2})\s*:\s*(.+?)\s*$/i;
const MILES = /^\s*miles\s+(\d{1,3}(?:\.\d)?)\s*-\s*(\d{1,3}(?:\.\d)?)\s*:\s*(.+?)\s*$/i;
const PER_MILE = /^\s*per mile(\s+round trip)?\s*:\s*(.+?)\s*$/i;
const MAX = /^\s*max miles\s*:\s*(\d{1,3}(?:\.\d)?)\s*$/i;

/** Is this one of the new rule lines (so the ZIP and town reader leaves it alone)? */
export const isMileLine = (line: string) => STATE.test(line) || MILES.test(line) || PER_MILE.test(line) || MAX.test(line);

/** The new rule lines, in the order written (other lines are left out). */
export function parseMileRules(raw: unknown): MileRule[] {
  const out: MileRule[] = [];
  for (const [i, line] of String(raw ?? "").replace(/\r/g, "").split("\n").entries()) {
    let m: RegExpExecArray | null;
    if ((m = STATE.exec(line))) {
      const c = dollars(m[2]);
      if (c !== null) out.push({ type: "state", match: m[1].toUpperCase(), cents: c, label: `State ${m[1].toUpperCase()}`, line: i });
    } else if ((m = MILES.exec(line))) {
      const c = dollars(m[3]);
      if (c !== null && Number(m[2]) > Number(m[1])) out.push({ type: "miles", from: Number(m[1]), to: Number(m[2]), cents: c, label: `${m[1]} to ${m[2]} miles`, line: i });
    } else if ((m = PER_MILE.exec(line))) {
      const c = dollars(m[2]);
      if (c !== null) out.push({ type: "perMile", cents: c, roundTrip: Boolean(m[1]), label: m[1] ? "Per mile, round trip" : "Per mile", line: i });
    } else if ((m = MAX.exec(line))) out.push({ type: "maxMiles", miles: Number(m[1]), label: `Max ${m[1]} miles`, line: i });
  }
  return out;
}

/** The save check for one of the new lines (null = fine). */
export function mileLineProblem(line: string): string | null {
  const show = `"${line.trim().slice(0, 40)}"`;
  let m: RegExpExecArray | null;
  if ((m = STATE.exec(line))) return dollars(m[2]) === null ? `${show}: the price should be an amount from $0 to $1,000.` : null;
  if ((m = MILES.exec(line))) return dollars(m[3]) === null ? `${show}: the price should be an amount from $0 to $1,000.` : Number(m[2]) <= Number(m[1]) ? `${show}: the second number of miles must be bigger.` : null;
  if ((m = PER_MILE.exec(line))) return dollars(m[2]) === null ? `${show}: the rate should be an amount from $0 to $1,000.` : null;
  return MAX.test(line) ? null : `${show}: not a rule.`;
}

/** The state at the end of an address ("..., Monroe, NY 10950"), or null. */
export function stateOf(address: string): string | null {
  const m = /,?\s*([A-Za-z]{2})\.?\s*(?:\d{5}(?:-\d{4})?)?\s*(?:,?\s*(?:usa|us|united states))?\s*$/i.exec(address.trim());
  return m ? m[1].toUpperCase() : null;
}

/** Straight-line miles between two points (haversine). */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 3958.8;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "41.34, -74.17" -> the warehouse spot, or null. */
export function warehouseSpot(raw: unknown): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(raw ?? ""));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const yes = (v: unknown) => v === true || v === "true" || v === "on";
export const deliveryMilesOn = (s: Record<string, unknown>) => yes(s.deliveryMilesOn);

export type RuleHit = { cents: number; label: string } | { outside: true; label: string } | null;

/**
 * The delivery price by the rules (ZIP and town rules as `zipTown`, already matched in written order, with their line
 * numbers), the new rule types and the rule order. `miles` places the house only when a distance rule needs it.
 */
export async function ruleQuote(address: string, s: Record<string, unknown>, zipTown: { cents: number; label: string; line: number; type: "zip" | "town" } | null, miles: () => Promise<number | null>): Promise<RuleHit> {
  const rules = parseMileRules(s.deliveryRules);
  const milesOn = deliveryMilesOn(s) && warehouseSpot(s.warehouseLatLng) !== null;
  let dist: number | null | undefined;
  const distance = async () => (dist === undefined ? (dist = milesOn ? await miles().catch(() => null) : null) : dist);
  const max = rules.find((r) => r.type === "maxMiles");
  if (milesOn && max && max.type === "maxMiles") {
    const d = await distance();
    if (d !== null && d > max.miles) return { outside: true, label: max.label };
  }
  const state = stateOf(address);
  const fits = async (r: MileRule): Promise<{ cents: number; label: string } | null> => {
    if (r.type === "state") return state === r.match ? { cents: r.cents, label: r.label } : null;
    if (r.type === "maxMiles" || !milesOn) return null;
    const d = await distance();
    if (d === null) return null;
    if (r.type === "miles") return d >= r.from && d < r.to ? { cents: r.cents, label: r.label } : null;
    return { cents: Math.round(r.cents * d * (r.roundTrip ? 2 : 1)), label: `${r.label} (${d.toFixed(1)} miles)` };
  };
  if (s.deliveryRuleOrder === "zip-distance-state-mile") {
    if (zipTown) return { cents: zipTown.cents, label: zipTown.label };
    for (const kind of ["miles", "state", "perMile"] as const) {
      for (const r of rules.filter((x) => x.type === kind)) {
        const h = await fits(r);
        if (h) return h;
      }
    }
    return null;
  }
  // written (today): the first line that fits, the ZIP and town lines included
  for (const r of rules.filter((x) => x.type !== "maxMiles")) {
    if (zipTown && zipTown.line < r.line) return { cents: zipTown.cents, label: zipTown.label };
    const h = await fits(r);
    if (h) return h;
  }
  return zipTown ? { cents: zipTown.cents, label: zipTown.label } : null;
}
