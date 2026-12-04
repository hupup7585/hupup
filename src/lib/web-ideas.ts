import { addDays, todayISO } from "@/lib/dates";

/**
 * Abraham's ideas list, Website #1, #3, #4, #5 and #17 (Dec 4, 2026, 11:05 AM: "all options possible ... but turn
 * off"). Each has its own switch, Off by default (today: none of this shows). New customer words are DRAFT: the
 * previews show the draft; the live site shows a feature only with the Owner's own words.
 *  #1 siteItemCalendarOn: a month view of free and booked days on each item page, from the same check New Booking
 *     uses (the item-page date check, never a number left). 1, 2 or 3 months (siteItemCalendarMonths).
 *  #3 siteCompareOn: /compare puts 2 to siteCompareMax (4) items side by side: photo, price (only while prices are
 *     shown), size (only while sizes are shown), and the Owner's item details (capacity, age, space, power, ...).
 *  #4 siteSpaceFitOn: /space-check: the visitor types the yard's length and width (feet); the items whose space
 *     (siteItemSpace, "Item | length | width", feet) fits with siteSpaceClearanceFt (5) on every side are listed.
 *  #5 siteItemGalleryOn: more photos and short videos per item (siteItemGallery, "Item | link, link, ..."; links to
 *     the Owner's photo storage (R2) or any https address; .mp4 and .webm play as videos).
 * #17 siteItemSchemaOn: product details for Google on each item page (name, description, photo, and the price only
 *     while prices are shown on the site).
 */
type St = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true" || v === "on";
const live = (env: Env) => env.VERCEL_ENV === "production";

function parseWords<T extends Record<string, string>>(text: unknown, names: string[]): Partial<T> {
  const out: Record<string, string> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && names.includes(m[1])) out[m[1]] = m[2];
  }
  return out as Partial<T>;
}
export function checkWordLines(text: string, names: string[]): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !names.includes(m[1])) return `Write one "name: words" per line. Names: ${names.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 240 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 240 characters.`;
  }
  return null;
}
/** Draft words on previews; on the live site only when every line is the Owner's. */
function wordsFor<T extends Record<string, string>>(own: unknown, draft: T, env: Env): T | null {
  const names = Object.keys(draft);
  const o = parseWords<T>(own, names);
  if (live(env) && names.some((k) => !o[k])) return null;
  return { ...draft, ...o };
}

/* ---------- #1 the free-days calendar ---------- */
export const DRAFT_CALENDAR_WORDS = { heading: "Free Dates", free: "Free", booked: "Booked", note: "Dates can change until you book. Please call us to reserve your date." };
export const CALENDAR_WORD_NAMES = Object.keys(DRAFT_CALENDAR_WORDS);
export const checkCalendarWords = (v: string) => checkWordLines(v, CALENDAR_WORD_NAMES);
export function calendarWords(s: St, env: Env = process.env) {
  return on(s.siteItemCalendarOn) ? wordsFor(s.siteItemCalendarWords, DRAFT_CALENDAR_WORDS, env) : null;
}
export const calendarMonths = (s: St) => (["1", "2", "3"].includes(String(s.siteItemCalendarMonths)) ? Number(s.siteItemCalendarMonths) : 1);
/** The days shown: today up to the same day N months on (Eastern time). */
export function calendarDays(months: number, now = new Date()): string[] {
  const start = todayISO(now);
  const [y, m, d] = start.split("-").map(Number);
  const end = new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
  const out: string[] = [];
  for (let x = start; x < end && out.length < 100; x = addDays(x, 1)) out.push(x);
  return out;
}
/** Months for the page: each with its days laid out by week (Sunday first); null = a blank square. */
export function monthGrid(days: string[]): { month: string; weeks: (string | null)[][] }[] {
  const by = new Map<string, string[]>();
  for (const d of days) by.set(d.slice(0, 7), [...(by.get(d.slice(0, 7)) ?? []), d]);
  return [...by].map(([month, ds]) => {
    const cells: (string | null)[] = Array(new Date(`${ds[0]}T12:00:00Z`).getUTCDay()).fill(null).concat(ds);
    const weeks: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return { month, weeks };
  });
}
const memo = new Map<string, { at: number; v: "free" | "booked" }>();
/** Free or booked per day (the item-page check; an error counts as booked); remembered for 10 minutes. */
export async function freeDays(productId: number, days: string[], check?: (id: number, d: string) => Promise<"free" | "booked">): Promise<Map<string, "free" | "booked">> {
  const f = check ?? (await import("@/lib/availability-info")).availabilityFor;
  const out = new Map<string, "free" | "booked">();
  const now = Date.now();
  for (const d of days) {
    const k = `${productId}:${d}`;
    const hit = !check && memo.get(k);
    if (hit && now - hit.at < 600_000) out.set(d, hit.v);
    else {
      const v = await f(productId, d);
      if (!check) memo.set(k, { at: now, v });
      out.set(d, v);
    }
  }
  return out;
}

/* ---------- #3 compare ---------- */
export const DRAFT_COMPARE_WORDS = { heading: "Compare Rentals", pick: "Pick Items to Compare", button: "Compare", price: "Price", size: "Size", link: "Compare with Other Rentals" };
export const COMPARE_WORD_NAMES = Object.keys(DRAFT_COMPARE_WORDS);
export const checkCompareWords = (v: string) => checkWordLines(v, COMPARE_WORD_NAMES);
export function compareWords(s: St, env: Env = process.env) {
  return on(s.siteCompareOn) ? wordsFor(s.siteCompareWords, DRAFT_COMPARE_WORDS, env) : null;
}
export const compareMax = (s: St) => (["2", "3", "4"].includes(String(s.siteCompareMax)) ? Number(s.siteCompareMax) : 4);
/** The picked items' slugs: known ones only, no repeats, up to the most allowed. */
export function comparePicks(v: unknown, known: string[], max: number): string[] {
  const list = (Array.isArray(v) ? v : v == null ? [] : [v]).map(String);
  return [...new Set(list.filter((x) => known.includes(x)))].slice(0, max);
}

/* ---------- #4 space check ---------- */
export const DRAFT_SPACE_WORDS = { heading: "Will It Fit in My Yard?", intro: "Type the length and width of your open, flat space in feet, and we will show the rentals that fit.", length: "Length (Feet)", width: "Width (Feet)", button: "Show What Fits", fits: "These rentals fit your space:", none: "None of our rentals fit that space. Please call us, and we will help you choose.", note: "We count {clear} feet of free space on every side. Please call us if you are not sure." };
export const SPACE_WORD_NAMES = Object.keys(DRAFT_SPACE_WORDS);
export const checkSpaceWords = (v: string) => checkWordLines(v, SPACE_WORD_NAMES);
export function spaceWords(s: St, env: Env = process.env) {
  return on(s.siteSpaceFitOn) ? wordsFor(s.siteSpaceWords, DRAFT_SPACE_WORDS, env) : null;
}
export function parseItemSpace(v: unknown): Map<string, { length: number; width: number }> {
  const out = new Map<string, { length: number; width: number }>();
  for (const line of String(v ?? "").replace(/\r/g, "").split("\n")) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length !== 3 || !p[0]) continue;
    const l = Number(p[1]), w = Number(p[2]);
    if (l > 0 && w > 0 && l <= 500 && w <= 500) out.set(p[0].toLowerCase(), { length: l, width: w });
  }
  return out;
}
export function checkItemSpace(v: string): string | null {
  for (const line of v.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length !== 3 || !p[0] || !(Number(p[1]) > 0 && Number(p[1]) <= 500) || !(Number(p[2]) > 0 && Number(p[2]) <= 500)) return `Write one item a line: Item name | length | width (feet, up to 500). This line is not right: "${line.trim().slice(0, 60)}"`;
  }
  return null;
}
export const clearanceFt = (s: St) => {
  const n = Number(s.siteSpaceClearanceFt);
  return Number.isFinite(n) && n >= 0 && n <= 20 ? n : 5;
};
/** Does an item fit a yard (either way round), with the free space on every side? */
export const fits = (item: { length: number; width: number }, yard: { length: number; width: number }, clear: number) => {
  const l = item.length + 2 * clear, w = item.width + 2 * clear;
  return (l <= yard.length && w <= yard.width) || (l <= yard.width && w <= yard.length);
};
export function yardOf(length: unknown, width: unknown): { length: number; width: number } | null {
  const l = Number(String(length ?? "").trim()), w = Number(String(width ?? "").trim());
  return l > 0 && w > 0 && l <= 2000 && w <= 2000 ? { length: l, width: w } : null;
}

/* ---------- #5 gallery ---------- */
export type Media = { url: string; video: boolean };
export function parseGallery(v: unknown): Map<string, Media[]> {
  const out = new Map<string, Media[]>();
  for (const line of String(v ?? "").replace(/\r/g, "").split("\n")) {
    const i = line.indexOf("|");
    if (i < 1) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    const urls = line.slice(i + 1).split(",").map((x) => x.trim()).filter((u) => /^(https:\/\/|\/api\/catalog-photo\/)[^\s"'<>]+$/.test(u)).slice(0, 12);
    if (name && urls.length) out.set(name, urls.map((url) => ({ url, video: /\.(mp4|webm)(\?|$)/i.test(url) })));
  }
  return out;
}
export function checkGallery(v: string): string | null {
  for (const line of v.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const i = line.indexOf("|");
    const urls = i > 0 ? line.slice(i + 1).split(",").map((x) => x.trim()).filter(Boolean) : [];
    if (i < 1 || !urls.length) return "Write one item a line: Item name | link, link, ... (photos or .mp4 videos).";
    if (urls.length > 12) return "Up to 12 photos or videos per item.";
    for (const u of urls) if (!/^(https:\/\/|\/api\/catalog-photo\/)[^\s"'<>]+$/.test(u)) return `This is not a photo or video link: "${u.slice(0, 60)}" (it must start with https:// or be from your photo storage).`;
  }
  return null;
}
export const itemGallery = (s: St, itemName: string): Media[] => (on(s.siteItemGalleryOn) ? (parseGallery(s.siteItemGallery).get(itemName.trim().toLowerCase()) ?? []) : []);

/* ---------- #17 product details for Google ---------- */
export function productSchema(s: St, item: { name: string; description: string; imageUrl: string | null; slug: string }, price: string | null, priceCents: number, base: string): Record<string, unknown> | null {
  if (!on(s.siteItemSchemaOn)) return null;
  const out: Record<string, unknown> = { "@context": "https://schema.org", "@type": "Product", name: item.name, url: `${base}/rentals/${item.slug}`, brand: { "@type": "Brand", name: "Hup Up Attractions" } };
  if (item.description.trim()) out.description = item.description.trim().slice(0, 500);
  if (item.imageUrl) out.image = item.imageUrl.startsWith("http") ? item.imageUrl : `${base}${item.imageUrl}`;
  // the price only while the site shows prices (the Owner's prices switch)
  if (price !== null && priceCents > 0) out.offers = { "@type": "Offer", price: (priceCents / 100).toFixed(2), priceCurrency: "USD", availability: "https://schema.org/InStock", url: `${base}/rentals/${item.slug}` };
  return out;
}
