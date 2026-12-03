/*
 * Hark for Abraham (Dec 1, 2026, B5, high): Admin > New Booking's directory suggestions ignored the house number, the
 * unit and the town / zip, so "48 Satmar Dr" listed every household on Satmar Drive (any house), cut to 12, and the
 * right house was often missing. The typed text is now split into address parts: a leading number is the house
 * (matched exactly, never as a prefix: "4 Satmar" never finds 48 or 480), street words match the street with the
 * short forms the directory prints (Dr = Drive, Rd = Road ...), a unit ("unit 302", "apt 302", "#302" or a number after
 * the street) matches the unit exactly, and a town or zip after a comma (or a 5-digit zip) filters too.
 */

/** Street words: the directory prints short forms (SATMAR DR); people type either. */
const SUFFIX: Record<string, string> = {
  drive: "dr", road: "rd", street: "st", avenue: "ave", boulevard: "blvd", lane: "ln", court: "ct", place: "pl",
  terrace: "ter", circle: "cir", parkway: "pkwy", highway: "hwy", heights: "hts", extension: "ext",
};
const LONG: Record<string, string> = Object.fromEntries(Object.entries(SUFFIX).map(([l, s]) => [s, l]));

/** The forms of one typed street word that can appear in the directory (short and long). */
export function streetWordForms(w: string): string[] {
  const v = w.toLowerCase().replace(/\.$/, "");
  const out = new Set([v]);
  if (SUFFIX[v]) out.add(SUFFIX[v]);
  if (LONG[v]) out.add(LONG[v]);
  if (v === "av") (out.add("ave"), out.add("avenue"));
  return [...out];
}

export type AddressQuery = { house: string; streetWords: string[]; unit: string | null; town: string | null; zip: string | null };

/**
 * Typed text as an address, or null when it is not one (no leading house number: a name or a street alone keeps the
 * word search). "48 Satmar Dr", "48 Satmar Drive unit 302", "48 Satmar Dr #302", "48 Satmar Dr 302",
 * "48 Satmar Dr, Monroe", "48 Satmar Dr Monroe NY 10950".
 */
export function parseAddressQuery(text: string): AddressQuery | null {
  const [main, ...parts] = text.split(",");
  const m = /^\s*(\d+[a-z]?)\s+(.+)$/i.exec(main);
  if (!m) return null;
  const house = m[1].toUpperCase();
  let tail = m[2].trim();
  let zip: string | null = null;
  let town: string | null = null;
  // a picked address reads "48 Satmar Drive, unit 302, Kiryas Joel, NY 10950": a part that is a unit joins the street
  const unitPart = /^\s*(?:(?:unit|apt|apartment|suite|ste)(?![a-z])|#)/i; // E3: never "Sterling", "Unity", "Apter"
  const rest = parts.filter((p) => !unitPart.test(p));
  for (const p of parts) if (unitPart.test(p)) tail += ` ${p.trim()}`;
  // a zip anywhere (5 digits), and "NY" / "New York"
  const all = [tail, ...rest].join(" ");
  const z = /\b(\d{5})\b/.exec(all);
  if (z) zip = z[1];
  const restText = rest.join(" ").replace(/\b\d{5}\b/g, " ").replace(/\b(ny|new york)\b/gi, " ").replace(/\s+/g, " ").trim();
  if (restText) town = restText;
  tail = tail.replace(/\b\d{5}\b/g, " ").replace(/\b(ny|new york)\b/gi, " ");
  // unit: "unit 302", "apt 302", "apartment 302", "suite 302", "#302", or a number after the street
  let unit: string | null = null;
  // Deep check Nov 30 21:00 E3: the word must end there ("12 Sterling Dr" is a street, not "ste" unit "RLING")
  const u = /(?:\b(?:unit|apt|apartment|suite|ste)(?![a-z])\.?\s*#?\s*|#\s*)([a-z0-9-]+)\b/i.exec(tail);
  if (u) {
    unit = u[1].toUpperCase();
    tail = tail.slice(0, u.index) + " " + tail.slice(u.index + u[0].length);
  }
  const words = tail.split(/\s+/).map((w) => w.trim()).filter(Boolean);
  if (!unit && words.length > 1 && /^\d+[a-z]?$/i.test(words[words.length - 1])) unit = words.pop()!.toUpperCase();
  const streetWords = words.filter((w) => /\p{L}/u.test(w)).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, "")).filter(Boolean);
  if (!streetWords.length) return null;
  return { house, streetWords, unit, town, zip };
}

/** Natural order for units ("2" before "10", letters after). */
export function unitOrder(a: string | null, b: string | null): number {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  return x.localeCompare(y, "en", { numeric: true, sensitivity: "base" });
}

/**
 * Amsterdam fix part 2 (Abraham, Dec 2, 2026, 6:39 PM ET): how well a directory row matches what was typed, for the
 * order of New Booking's suggestions (every row already has the house number typed). The unit typed counts most, then
 * the ZIP, then the town, then the whole street name typed ("6 Amsterdam Way" over a longer street that only starts so).
 */
export function directoryMatchScore(row: { unit: string | null; zip: string; town: string; street: string }, q: AddressQuery): number {
  let n = 0;
  if (q.unit && (row.unit ?? "").trim().toUpperCase() === q.unit) n += 8;
  if (q.zip && String(row.zip ?? "").trim() === q.zip) n += 4;
  if (q.town && String(row.town ?? "").toLowerCase().includes(q.town.toLowerCase())) n += 2;
  const typed = new Set(q.streetWords.flatMap(streetWordForms));
  const words = String(row.street ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length && words.every((w) => typed.has(w))) n += 1;
  return n;
}

/** How many directory suggestions New Booking shows (All Settings, 5 to 50; 12 as before). */
export function directorySuggestMax(st: Record<string, unknown> | null | undefined): number {
  const n = Number(String(st?.directorySuggestMax ?? "").trim());
  return Number.isInteger(n) && n >= 5 && n <= 50 ? n : 12;
}

/**
 * Decided item A20 (Nov 30, 2026): the directory search matches the start of a name (the decision). The listed
 * alternative, a fuzzy mode (directoryFuzzyOn, Off), is tried only when nothing matches: a name one letter off (two for
 * names of six letters or more), for example "Glick" or "Gluk" finds Gluck. The house number is never fuzzy.
 */
export const directoryFuzzyOn = (st: Record<string, unknown> | null | undefined) => st?.directoryFuzzyOn === true;
export function editDistance(a: string, b: string): number {
  const x = a.toLowerCase(), y = b.toLowerCase();
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
/** How far a typed word is from a name (0 = the name starts with it), or null when it is too far. */
export function fuzzyNameScore(word: string, name: string | null | undefined): number | null {
  const w = word.trim().toLowerCase(), n = (name ?? "").trim().toLowerCase();
  if (w.length < 3 || !n) return null;
  if (n.startsWith(w)) return 0;
  const allowed = w.length >= 6 ? 2 : 1;
  const d = Math.min(editDistance(w, n), editDistance(w, n.slice(0, w.length)));
  return d <= allowed ? d : null;
}
