/**
 * Capitals style guide (Abraham, Nov 30, 2026, 12:51 AM ET; docs/style-guide-capitals.md). Headings, page and tab titles,
 * buttons, menu and nav labels, card titles, table column headers and form field labels use Title Case: every word
 * starts with a capital, except the short words below, which stay lowercase unless they are the first or last word, or
 * follow a colon (rule 6). Hyphenated words capitalize both parts ("Two-Day Rental"). Only the capitals change, never a
 * word or a punctuation mark. ALL-CAPS words become Title Case (rule 3) except the kept spellings of rule 4: SMS keywords
 * (STOP, HELP, START, UNSTOP, JOIN, NOPROMO), abbreviations (SMS, FAQ, NY, AM, PM, ID, PDF, URL, ZIP, USA) and the brand
 * "Hup Up Attractions". Full sentences and paragraphs stay in sentence case and never go through this.
 */
export const TITLE_CASE_SMALL_WORDS = ["a", "an", "the", "and", "but", "or", "nor", "for", "so", "yet", "as", "at", "by", "in", "of", "off", "on", "per", "to", "up", "via", "with"] as const;
const SMALL = new Set<string>(TITLE_CASE_SMALL_WORDS);
/** Rule 4: kept exactly as written (all capitals). */
export const KEPT_CAPS = ["STOP", "HELP", "START", "UNSTOP", "JOIN", "NOPROMO", "PROMO", "SMS", "MMS", "FAQ", "NY", "AM", "PM", "ET", "ID", "PDF", "URL", "ZIP", "USA", "PIN", "CSV", "OFX", "QFX", "JPG", "JPEG", "PNG", "GIF", "HTTP", "HTTPS", "POST", "GET", "API", "IVR", "QR"] as const;
const KEPT = new Set<string>(KEPT_CAPS);

function capWord(w: string, lower: boolean): string {
  // a hyphenated word: each part on its own (a short word inside stays lowercase, rule 6)
  if (/[A-Za-z]-[A-Za-z]/.test(w)) return w.split("-").map((p, i) => capWord(p, i > 0 && SMALL.has(p.toLowerCase()))).join("-");
  const m = w.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z'’]*)(.*)$/);
  if (!m) return w; // a number, a sign
  const [, lead, core, rest] = m;
  if (KEPT.has(core)) return w; // NY, SMS, STOP ...
  const caps = core.length > 1 && core === core.toUpperCase();
  const body = caps ? core.toLowerCase() : core; // ALL CAPS -> Title Case (rule 3); "iPhone"-like words keep their inner capitals
  const out = lower ? body.toLowerCase() : body[0].toUpperCase() + body.slice(1);
  return lead + out + rest;
}

/** "Back to homepage" -> "Back to Homepage"; "BRINGING SOMETHING SPECIAL TO EVERY OCCASION" -> "Bringing Something Special to Every Occasion". */
export function titleCase(text: string): string {
  const parts = text.split(/(\s+)/); // keeps the spaces as they are
  const idx = parts.map((p, i) => (/\S/.test(p) ? i : -1)).filter((i) => i >= 0);
  const first = idx[0];
  const last = idx[idx.length - 1];
  let afterColon = false;
  return parts
    .map((p, i) => {
      if (!/\S/.test(p)) return p;
      const bare = p.replace(/^[^A-Za-z]+/, "").replace(/[^A-Za-z'’].*$/, "").toLowerCase();
      // "Hup Up Attractions": "Up" belongs to the brand name and keeps its capital
      const brandUp = bare === "up" && /^Hup$/i.test((parts[i - 2] ?? "").trim());
      const lower = i !== first && i !== last && !afterColon && !brandUp && SMALL.has(bare) && /^[A-Za-z]/.test(p);
      afterColon = /:$/.test(p);
      return capWord(p, lower);
    })
    .join("");
}
