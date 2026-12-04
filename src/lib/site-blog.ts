import { isValidISO, todayISO } from "@/lib/dates";

/**
 * New plan, future phase built as a switch (Abraham, Dec 3, 2026, 1:39 PM; D1 #711-733 blog): a news and party ideas
 * page at /blog, listing the Owner's own pages (Your pages) that he marks as posts, newest first, each with its date
 * and its first words. Off by default ("siteBlogOn"); the posts are his own pages, so their words are already his.
 * "siteBlogPosts": one line per post, "page address | date", for example "summer-party-ideas | 2026-12-03".
 * A post shows only while its page is on (and its publish dates allow it). The /blog page's own heading and intro are
 * new customer words: DRAFT until Abraham approves them ("siteBlogWords"); without them there is no /blog page on
 * the live site.
 */
export type BlogWords = { heading: string; intro: string; more: string };
export const DRAFT_BLOG_WORDS: BlogWords = { heading: "Party Ideas and News", intro: "Ideas for your next party and news from Hup Up Attractions.", more: "Read more" };
export const BLOG_WORD_NAMES = Object.keys(DRAFT_BLOG_WORDS) as (keyof BlogWords)[];
export const BLOG_MAX = 100;

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseBlogPosts(v: unknown): { slug: string; date: string }[] {
  return String(v ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p.length === 2 && p[0] && isValidISO(p[1]))
    .filter((p, i, all) => all.findIndex((q) => q[0] === p[0]) === i) // audit Dec 4: a page listed twice shows once (the first line)
    .map(([slug, date]) => ({ slug, date }));
}
export function checkBlogPosts(v: string): string | null {
  const lines = String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > BLOG_MAX) return `Up to ${BLOG_MAX} posts.`;
  const seen = new Set<string>();
  for (const l of lines) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 2 || !p[0]) return `"${l.slice(0, 40)}": write the page address | the date, for example summer-party-ideas | 2026-12-03.`;
    if (!/^[a-z0-9-]+$/.test(p[0])) return `"${p[0]}": use the page's address from Your pages (small letters, numbers and dashes).`;
    if (!isValidISO(p[1])) return `"${l.slice(0, 40)}": write the date as year-month-day, for example 2026-12-03.`;
    if (seen.has(p[0])) return `"${p[0]}" is listed twice.`;
    seen.add(p[0]);
  }
  return null;
}
export function parseBlogWords(text: unknown): Partial<BlogWords> {
  const out: Partial<BlogWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (BLOG_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof BlogWords] = m[2];
  }
  return out;
}
export function checkBlogWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m || !(BLOG_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${BLOG_WORD_NAMES.join(", ")}.`;
    if (m[2].length > 200) return `"${m[1]}": keep it to 200 characters.`;
    if (/[<>]/.test(m[2])) return "Plain words only: no < or > signs.";
  }
  return null;
}

export type BlogPost = { slug: string; title: string; date: string; excerpt: string };

/** The /blog page: null while off, before any post shows, or (live site) before the page words are his. Future dates wait. */
export async function blogPage(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env, now = new Date()): Promise<{ words: BlogWords; posts: BlogPost[] } | null> {
  if (!on(s.siteBlogOn)) return null;
  const own = String(s.siteBlogWords ?? "").trim();
  if (!own && env.VERCEL_ENV === "production") return null;
  const { sitePages, pageDescription } = await import("@/lib/site-pages");
  const { pageShownNow } = await import("@/lib/page-schedule");
  const pages = new Map(sitePages(s.sitePages).filter((p) => p.on && pageShownNow(s, p.slug, now)).map((p) => [p.slug, p]));
  const today = todayISO(now);
  const posts = parseBlogPosts(s.siteBlogPosts)
    .filter((x) => pages.has(x.slug) && x.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((x) => ({ slug: x.slug, date: x.date, title: pages.get(x.slug)!.title, excerpt: pageDescription(pages.get(x.slug)!) }));
  if (!posts.length) return null;
  return { words: { ...DRAFT_BLOG_WORDS, ...parseBlogWords(own) }, posts };
}

/** A post's date in words, for example "December 3, 2026". */
export const blogDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
