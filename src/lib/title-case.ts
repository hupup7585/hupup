/**
 * Website Title Case rule (Abraham, Nov 29, 2026, 4:21 PM ET: "every word on the website (what's needed) should start
 * with capital letters, it must be highly professional"). Headings, page titles, section titles, buttons, link labels,
 * menu and navigation items, tabs, form field labels, badges and card titles on the public website, the pay page and
 * /paid use Title Case: every word starts with a capital letter, except these short words, which stay lowercase unless
 * they are the first or last word. Only the capital letters change, never the words; a word already in capitals (NY,
 * SMS, an ALL-CAPS heading) and brand names (Hup Up Attractions) are kept exactly. Full sentences and paragraphs (body
 * text, help text, error and confirmation messages, Terms, SMS Terms, Privacy) stay in normal sentence case.
 */
export const TITLE_CASE_SMALL_WORDS = ["a", "an", "the", "and", "but", "or", "nor", "for", "to", "at", "by", "in", "of", "on", "up", "as", "per", "via"] as const;
const SMALL = new Set<string>(TITLE_CASE_SMALL_WORDS);

/** "Back to homepage" -> "Back to Homepage"; "First name (optional)" -> "First Name (Optional)". */
export function titleCase(text: string): string {
  const parts = text.split(/(\s+)/); // keeps the spaces as they are
  const words = parts.map((p, i) => ({ p, i })).filter((x) => /\S/.test(x.p));
  const first = words[0]?.i;
  const last = words[words.length - 1]?.i;
  return parts
    .map((p, i) => {
      if (!/\S/.test(p)) return p;
      const m = p.match(/^([^A-Za-z]*)([A-Za-z])(.*)$/);
      if (!m) return p; // a number, a sign
      const [, lead, letter, rest] = m;
      const bare = (letter + rest).replace(/[^A-Za-z'’].*$/, "").toLowerCase();
      // "Hup Up Attractions": "Up" is part of the brand name and keeps its capital
      const brandUp = bare === "up" && /^Hup\s*$/.test((parts[i - 2] ?? "").trim()) && letter === "U";
      const allCaps = (letter + rest).replace(/[^A-Za-z]/g, "").length > 1 && (letter + rest) === (letter + rest).toUpperCase();
      if (allCaps) return p; // NY, SMS, PDF, an ALL-CAPS heading: exactly as written
      if (i !== first && i !== last && SMALL.has(bare) && !brandUp && !lead) return lead + letter.toLowerCase() + rest;
      return lead + letter.toUpperCase() + rest;
    })
    .join("");
}
