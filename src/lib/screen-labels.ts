/**
 * New plan A837 (Abraham's list, Dec 3, 2026, 2:52 PM ET): rename words on the Admin screens, for example Quote to
 * Estimate. Switch screenLabelsOn (Off = every label as today) and the list screenLabelRenames, one "Old = New" a line.
 * Whole words only, matching the first letter's case (Quote, quote); write plurals on their own line (Quotes = Estimates).
 * It renames the Admin menu labels and the headings that call screenLabel(); stored data, customer texts, emails and
 * the website are never changed.
 */
type St = Record<string, unknown> | null | undefined;
export const screenLabelsOn = (st: St) => st?.screenLabelsOn === true;

export type Renames = [string, string][];

export function parseRenames(raw: unknown): Renames {
  const out: Renames = [];
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const m = line.match(/^\s*([^=<>]{1,40}?)\s*=\s*([^=<>]{1,40}?)\s*$/);
    if (m && m[1] && m[2] && m[1].toLowerCase() !== m[2].toLowerCase()) out.push([m[1], m[2]]);
  }
  return out.slice(0, 30);
}

export function renamesFor(st: St): Renames {
  return screenLabelsOn(st) ? parseRenames(st?.screenLabelRenames) : [];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The label with each rename applied (longest first, so "Quote Requests" wins over "Quote"). */
export function screenLabel(text: string, renames: Renames): string {
  if (!renames.length || !text) return text;
  let out = text;
  for (const [from, to] of [...renames].sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`\\b${esc(from)}\\b`, "gi"), (hit) => (hit.charAt(0) === hit.charAt(0).toUpperCase() ? capFirst(to) : lowFirst(to)));
  }
  return out;
}
