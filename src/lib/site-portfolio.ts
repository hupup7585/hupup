/**
 * Coverage A693 (Complete Rental System, Appendix A p46: portfolio of past events), built as a switch (Abraham, Dec 3,
 * 2026, 2:52 PM). Off by default ("sitePortfolioOn"): no portfolio page, as today.
 * On: /past-events shows the Owner's photos, each with his own short caption ("sitePortfolio", one
 * "photo link | caption" per line; photos from the Catalog or the media library, or any https link). The page title
 * and intro are new customer words: DRAFT until Abraham approves them ("sitePortfolioWords"); without them the page
 * shows on the preview site only.
 */
export type PortfolioWords = { heading: string; intro: string };
export const DRAFT_PORTFOLIO_WORDS: PortfolioWords = {
  heading: "Past Events",
  intro: "A few of the parties and events we have set up. Call us to plan yours.",
};
export const PORTFOLIO_WORD_NAMES = Object.keys(DRAFT_PORTFOLIO_WORDS) as (keyof PortfolioWords)[];
export type PortfolioPhoto = { src: string; caption: string };

const on = (v: unknown) => v === true || v === "true" || v === "on";
const photoOk = (src: string) => /^\/api\/(catalog-photo|media)\/[A-Za-z0-9/_.-]+$/.test(src) || /^https:\/\/[^\s"'<>]+$/.test(src);

export function parsePortfolio(text: unknown): PortfolioPhoto[] {
  const out: PortfolioPhoto[] = [];
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length === 2 && photoOk(p[0]) && p[1]) out.push({ src: p[0], caption: p[1] });
  }
  return out;
}
export function checkPortfolio(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  for (const line of lines) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length !== 2 || !p[1]) return "Write one photo per line as: photo link | caption.";
    if (!photoOk(p[0])) return `"${p[1].slice(0, 30)}": use a photo from the Catalog or the media library, or a link that starts with https://.`;
    if (/[<>]/.test(p[1]) || p[1].length > 200) return `"${p[1].slice(0, 30)}": plain words, up to 200 characters.`;
  }
  return lines.length > 60 ? "Up to 60 photos." : null;
}
export function parsePortfolioWords(text: unknown): Partial<PortfolioWords> {
  const out: Partial<PortfolioWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (PORTFOLIO_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof PortfolioWords] = m[2];
  }
  return out;
}
export function checkPortfolioWords(text: string): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(PORTFOLIO_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${PORTFOLIO_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 300 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 300 characters.`;
  }
  return null;
}

/** The page while it may show: null = Off, no photos, or (live site) the words are not yet the Owner's. */
export function portfolioPage(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): { words: PortfolioWords; photos: PortfolioPhoto[] } | null {
  if (!on(s.sitePortfolioOn)) return null;
  const photos = parsePortfolio(s.sitePortfolio);
  if (!photos.length) return null;
  const own = parsePortfolioWords(s.sitePortfolioWords);
  if (env.VERCEL_ENV === "production" && PORTFOLIO_WORD_NAMES.some((k) => !own[k])) return null;
  return { words: { ...DRAFT_PORTFOLIO_WORDS, ...own }, photos };
}
