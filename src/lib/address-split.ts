/**
 * One address split for Sola's billing and delivery fields (main session's item B, Nov 30, 2026): used by the payment
 * link prefill (pay-prefill.ts) and the card's billing address (billing-address.ts). No database here, so it also runs
 * in the browser.
 *
 *   "99 Nowhere Lane, Unit 2, Monroe, NY 10950"  -> street "99 Nowhere Lane, Unit 2", city "Monroe", NY, 10950
 *   "12 Forest Rd, Monroe NY 10950"              -> street "12 Forest Rd", city "Monroe", NY, 10950   (no comma before the state)
 *   "12 Forest Road, Monroe, NY, 10950"          -> street "12 Forest Road", city "Monroe", NY, 10950 (a comma before the ZIP)
 *   "7 Bakertown Rd, Monroe, New York 10950"     -> state NY
 * Anything unclear stays in the street, with the ZIP when one is there (as before).
 */
export type SplitAddress = { street?: string; city?: string; state?: string; zip?: string };

const STATE = "([A-Za-z]{2}|New York)";
const ZIP = "(\\d{5})(?:-\\d{4})?";
const stateOf = (s: string) => (s.length === 2 ? s.toUpperCase() : "NY");

export function splitUsAddress(address: string | null | undefined): SplitAddress {
  const a = (address ?? "").replace(/\s+/g, " ").trim();
  if (!a) return {};
  const parts = a.split(",").map((x) => x.trim()).filter(Boolean);
  const last = parts.at(-1) ?? "";
  // "..., City, ST ZIP"
  let m = new RegExp(`^${STATE}\\s+${ZIP}$`, "i").exec(last);
  if (m && parts.length >= 3) return { street: parts.slice(0, -2).join(", "), city: parts.at(-2), state: stateOf(m[1]), zip: m[2] };
  // "..., City, ST, ZIP"
  const zipOnly = new RegExp(`^${ZIP}$`).exec(last);
  const st = parts.length >= 4 ? new RegExp(`^${STATE}$`, "i").exec(parts.at(-2) ?? "") : null;
  if (zipOnly && st) return { street: parts.slice(0, -3).join(", "), city: parts.at(-3), state: stateOf(st[1]), zip: zipOnly[1] };
  // "..., City ST ZIP" (no comma before the state): the city is the words before the state
  m = new RegExp(`^(.*?[A-Za-z].*?)\\s+${STATE}\\s+${ZIP}$`, "i").exec(last);
  if (m && parts.length >= 2 && !/\d/.test(m[1])) return { street: parts.slice(0, -1).join(", "), city: m[1].trim(), state: stateOf(m[2]), zip: m[3] };
  const zip = a.match(/\b(\d{5})\b(?!.*\d{5})/)?.[1];
  return { street: a, ...(zip ? { zip } : {}) };
}
