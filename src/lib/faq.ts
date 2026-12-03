/**
 * New plan P1-11 (Website-First p3 A and p4 H; Dec 3, 2026): the FAQ page (/faq). Off by default (siteFaqOn). The
 * questions and answers are the Owner's own words (siteFaq, saved with his approval), written as
 *     Q: question
 *     A: answer
 * with a blank line between them. A question may have a line "Dates: 2026-12-10 to 2027-01-02" (or "to -"), used only
 * while siteFaqDatesOn is on (Off = every question shows, as today); the dates line never shows to customers. A search box shows when there are more than 10. The page's own words (heading,
 * search label, "no match" line, the call line) are DRAFT until the Owner saves his own (siteFaqWords): the live site
 * shows the page only with both his questions and his page words. Client-safe (no server imports).
 */
export type FaqItem = { q: string; a: string; from?: string; to?: string | null };
/** Optional dates for one question (Dec 3, 2026, used only with siteFaqDatesOn): "Dates: 2026-12-10 to 2027-01-02" or "to -". */
const DATES_LINE = /^[ \t]*Dates:[ \t]*(\S+)[ \t]+to[ \t]+(\S+)[ \t]*$/im;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const okDay = (d: string) => ISO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export type FaqWords = { heading: string; intro: string; search: string; none: string; call: string };
export const FAQ_WORD_NAMES = ["heading", "intro", "search", "none", "call"] as const;
export const DRAFT_FAQ_WORDS: FaqWords = {
  heading: "Questions and Answers",
  intro: "Answers to the questions we hear most. Still not sure? Give us a call.",
  search: "Search the questions",
  none: "No question matches. Please call us and we will be happy to help.",
  call: "Call us",
};
export const FAQ_MAX = 60;
export const FAQ_SEARCH_FROM = 11;

export function parseFaq(v: string): FaqItem[] {
  return String(v ?? "")
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((b) => {
      // the dates line is never part of the answer the customer reads
      const d = DATES_LINE.exec(b);
      const m = /^\s*Q:\s*([\s\S]+?)\n\s*A:\s*([\s\S]+?)\s*$/.exec(d ? b.replace(DATES_LINE, "") : b);
      if (!m) return null;
      const item: FaqItem = { q: m[1].replace(/\s*\n\s*/g, " ").trim(), a: m[2].replace(/\s*\n\s*/g, " ").trim() };
      if (d && okDay(d[1]) && (d[2] === "-" || okDay(d[2]))) Object.assign(item, { from: d[1], to: d[2] === "-" ? null : d[2] });
      return item;
    })
    .filter((x): x is FaqItem => Boolean(x));
}

export function checkFaq(v: string): string | null {
  const t = String(v ?? "").replace(/\r/g, "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  const blocks = t.split(/\n\s*\n/).filter((b) => b.trim());
  if (blocks.length > FAQ_MAX) return `Up to ${FAQ_MAX} questions.`;
  for (const b of blocks) {
    if (!/^\s*Q:\s*\S[\s\S]*\n\s*A:\s*\S/.test(b)) return `"${b.trim().slice(0, 40)}": write each one as Q: the question, then A: the answer on the next line, with a blank line between them.`;
    const d = DATES_LINE.exec(b);
    if (d && (!okDay(d[1]) || (d[2] !== "-" && !okDay(d[2])))) return `"${b.trim().slice(0, 40)}": write the dates as Dates: 2026-12-10 to 2027-01-02 (or to - for no end).`;
    if (d && d[2] !== "-" && d[2] < d[1]) return `"${b.trim().slice(0, 40)}": the end date is before the start date.`;
    if (b.length > 2000) return `"${b.trim().slice(0, 40)}": keep each question and answer under 2,000 characters.`;
  }
  return null;
}

export function parseFaqWords(text: string): Partial<FaqWords> {
  const out: Partial<FaqWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (FAQ_WORD_NAMES as readonly string[]).includes(m[1])) out[m[1] as keyof FaqWords] = m[2];
  }
  return out;
}
export function checkFaqWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(FAQ_WORD_NAMES as readonly string[]).includes(m[1])) return `"${line.slice(0, 40)}": write one of ${FAQ_WORD_NAMES.join(", ")}, a colon, then the words.`;
    if (!m[2].trim() || m[2].length > 300) return `"${m[1]}": 1 to 300 characters.`;
  }
  return null;
}

/** The questions matching a search (every word of the search, in the question or the answer). */
export function faqMatches(items: FaqItem[], search: string): FaqItem[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((x) => {
    const t = `${x.q} ${x.a}`.toLowerCase();
    return words.every((w) => t.includes(w));
  });
}

/** Whether the page shows, and with which words (null = no page). */
/** Long list C (Dec 3, 2026): the search box shows from this many questions (Admin number; 11 = today). */
export function faqSearchFrom(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.siteFaqSearchFrom ?? FAQ_SEARCH_FROM));
  return Number.isFinite(n) && n >= 1 && n <= 200 ? n : FAQ_SEARCH_FROM;
}

/** Whether a question shows on this New York day (no dates = always; both dates included). */
export const faqShownOn = (x: FaqItem, day: string) => !x.from || (x.from <= day && (x.to == null || day <= x.to));
const todayNY = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export function faqPage(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env, now: Date = new Date()): { items: FaqItem[]; words: FaqWords; searchFrom: number } | null {
  if (!(s.siteFaqOn === true || s.siteFaqOn === "on" || s.siteFaqOn === "true")) return null;
  const datesOn = s.siteFaqDatesOn === true || s.siteFaqDatesOn === "on" || s.siteFaqDatesOn === "true";
  const items = parseFaq(String(s.siteFaq ?? "")).filter((x) => !datesOn || faqShownOn(x, todayNY(now)));
  if (!items.length) return null;
  const own = String(s.siteFaqWords ?? "").trim();
  if (env.VERCEL_ENV === "production" && !own) return null;
  return { items, words: { ...DRAFT_FAQ_WORDS, ...parseFaqWords(own) }, searchFrom: faqSearchFrom(s) };
}

export function faqJsonLdFor(items: FaqItem[]) {
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map((q) => ({ "@type": "Question", name: q.q, acceptedAnswer: { "@type": "Answer", text: q.a } })) };
}
