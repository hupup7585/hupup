/**
 * Long list A audit (Dec 3, 2026): a search description taken from the page's own words, kept to 160 characters and cut
 * after a whole word (never "...and sha"). Nothing is added: the words are the Owner's (or the draft on preview).
 */
export function cutAtWord(text: string, max = 160): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  const at = head.lastIndexOf(" ");
  return (at > 0 ? head.slice(0, at) : t.slice(0, max)).replace(/[\s,;:–-]+$/, "");
}
