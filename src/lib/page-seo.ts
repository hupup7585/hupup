/**
 * New plan P1-17 (Website-First p5 3.3; Dec 3, 2026): search settings per Owner page, and permanent moves from old
 * page addresses. Off by default (sitePageSeoOn): pages work as today (indexed on the live site, the site's sharing
 * picture, no moves). On:
 *   sitePageSeo, one per line:   page name | index or noindex | sharing picture address (or -)
 *   sitePageMoves, one per line: old page name | new page name   (/p/old sends a permanent move to /p/new)
 * Each page keeps its own canonical address (/p/name). Preview sites stay noindex whatever is set (src/lib/seo.ts).
 * Next.js answers a permanent move with 308, which Google treats like 301 (noted for the Owner).
 */
export type PageSeo = { slug: string; noindex: boolean; image: string | null };
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const on = (s: Record<string, unknown>) => s.sitePageSeoOn === true || s.sitePageSeoOn === "on" || s.sitePageSeoOn === "true";
const lines = (v: unknown) => String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
const okImage = (u: string) => /^https:\/\/[^\s<>"]+$/.test(u) || /^\/(?!\/)[^\s<>"\\]*$/.test(u); // a path here, never //other-site

export function checkPageSeo(v: string): string | null {
  const ls = lines(v);
  if (ls.length > 20) return "Up to 20 lines.";
  // long list A (Dec 3, 2026): Middletown is served but never shown on the website (titles, descriptions, pictures)
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  const seen = new Set<string>();
  for (const l of ls) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 3) return `"${l.slice(0, 40)}": write page name | index or noindex | sharing picture address (or -).`;
    const [slug, idx, img] = p;
    if (!SLUG.test(slug)) return `"${slug}": the page name as in its address (/p/name).`;
    if (seen.has(slug)) return `"${slug}" is listed twice.`;
    seen.add(slug);
    if (!/^(index|noindex)$/i.test(idx)) return `"${slug}": write index or noindex.`;
    if (img !== "-" && !okImage(img)) return `"${slug}": the picture address starts with https:// or /, or write -.`;
  }
  return null;
}

export function checkPageMoves(v: string): string | null {
  const ls = lines(v);
  if (ls.length > 50) return "Up to 50 moves.";
  const from = new Set<string>();
  for (const l of ls) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 2 || !SLUG.test(p[0]) || !SLUG.test(p[1])) return `"${l.slice(0, 40)}": write old page name | new page name (small letters, numbers and dashes).`;
    if (p[0] === p[1]) return `"${p[0]}": the old and new names are the same.`;
    if (from.has(p[0])) return `"${p[0]}" is moved twice.`;
    from.add(p[0]);
  }
  const map = new Map(ls.map((l) => l.split("|").map((x) => x.trim()) as [string, string]));
  for (const start of map.keys()) {
    let cur = start;
    for (let i = 0; i <= map.size; i++) {
      const next = map.get(cur);
      if (!next) break;
      if (next === start) return `"${start}": the moves go in a circle.`;
      cur = next;
    }
  }
  return null;
}

export function pageSeo(s: Record<string, unknown>, slug: string): PageSeo | null {
  if (!on(s)) return null;
  for (const l of lines(s.sitePageSeo)) {
    const [name, idx, img] = l.split("|").map((x) => x.trim());
    if (name === slug && /^(index|noindex)$/i.test(idx ?? "")) return { slug, noindex: idx.toLowerCase() === "noindex", image: img && img !== "-" && okImage(img) ? img : null };
  }
  return null;
}

/** Where an old page address now lives, or null (only while the switch is on). */
export function pageMovedTo(s: Record<string, unknown>, slug: string): string | null {
  if (!on(s) || checkPageMoves(String(s.sitePageMoves ?? "")) !== null) return null;
  for (const l of lines(s.sitePageMoves)) {
    const [from, to] = l.split("|").map((x) => x.trim());
    if (from === slug) return to;
  }
  return null;
}

/**
 * Long list A audit (Dec 3, 2026): where an old address finally leads (a moved to b, b moved to c: c), so the visitor
 * gets one move, not several. Up to 10 steps (Admin refuses circles anyway).
 */
export function pageFinalMove(s: Record<string, unknown>, slug: string): string | null {
  let to = pageMovedTo(s, slug);
  for (let i = 0; to && i < 10; i++) {
    const next = pageMovedTo(s, to);
    if (!next || next === slug) break;
    to = next;
  }
  return to;
}

/** Pages set to noindex are left out of the list for Google. */
export const pageNoindex = (s: Record<string, unknown>, slug: string) => pageSeo(s, slug)?.noindex === true;
