import { titleCase } from "@/lib/title-case";
/**
 * New plan, document difference 8 (D1 #705-710: GA4, Google Ads, Meta pixel; D1 p10 and p15: off until approved) and
 * the cookie notice (D1 #711-733), built as a switch by Abraham's rule (Dec 3, 2026, 1:39 PM). Free services; nothing
 * is bought. Off by default (today: no third-party analytics, only our own daily counts).
 *
 * When "siteAnalyticsOn" is on, on the live site only:
 * - a cookie notice asks first; nothing from Google or Meta loads until the visitor taps Accept (Decline = nothing);
 * - then only the IDs typed in Admin load: Google Analytics 4 (G-...), Google Ads (AW-...), Meta pixel (digits).
 * The notice's words are new customer words: DRAFT until Abraham approves them ("siteCookieWords"); without his words
 * nothing shows or loads on the live site. Never on Admin pages or a customer's private links.
 * Question for Abraham (D1 decision 33, plan question 6): none (today), Google Analytics, or ads pixels too; the
 * Privacy Policy line about them: built around it as "siteAnalyticsPrivacyLine" (below; draft on previews only).
 */
export type CookieWords = { text: string; accept: string; decline: string };
export const DRAFT_COOKIE_WORDS: CookieWords = {
  text: "We use cookies to see how our website is used and to improve it. Is that OK with you?",
  accept: "Accept",
  decline: "No thanks",
};
export const COOKIE_WORD_NAMES = Object.keys(DRAFT_COOKIE_WORDS) as (keyof CookieWords)[];

export const GA4_ID = /^G-[A-Z0-9]{4,12}$/;
export const ADS_ID = /^AW-\d{6,12}$/;
export const PIXEL_ID = /^\d{10,20}$/;
/** Microsoft Clarity project code (free heat maps and visit recordings): the open heat-map question, built around (Dec 4). */
export const CLARITY_ID = /^[a-z0-9]{8,12}$/;

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseCookieWords(text: unknown): Partial<CookieWords> {
  const out: Partial<CookieWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (COOKIE_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof CookieWords] = m[2];
  }
  return out;
}
export function checkCookieWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m || !(COOKIE_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${COOKIE_WORD_NAMES.join(", ")}.`;
    if (m[2].length > (m[1] === "text" ? 300 : 30)) return `"${m[1]}": keep it to ${m[1] === "text" ? 300 : 30} characters.`;
    if (/[<>]/.test(m[2])) return "Plain words only: no < or > signs.";
  }
  return null;
}
export const checkGa4 = (v: string) => (!v.trim() || GA4_ID.test(v.trim()) ? null : "Write the Google Analytics code like G-ABC123XYZ, or leave it empty.");
export const checkAds = (v: string) => (!v.trim() || ADS_ID.test(v.trim()) ? null : "Write the Google Ads code like AW-123456789, or leave it empty.");
export const checkClarity = (v: string) => (!v.trim() || CLARITY_ID.test(v.trim()) ? null : "Write the Microsoft Clarity project code (small letters and numbers, like abcd1234ef), or leave it empty.");
export const checkPixel = (v: string) => (!v.trim() || PIXEL_ID.test(v.trim()) ? null : "Write the Meta pixel code (numbers only), or leave it empty.");

export type AnalyticsSetup = { words: CookieWords; ga4: string | null; ads: string | null; pixel: string | null; clarity: string | null; choices: string | null };
/** Audit Dec 4: the label of the link that lets a visitor change their cookie choice; the Owner's own words only
 *  (no draft: the notice runs on the live site only), empty = no link. */
export function checkChoicesLabel(v: string): string | null {
  const t = String(v ?? "").trim();
  return !t || (t.length <= 40 && !/[<>]/.test(t)) ? null : "Plain words, up to 40 characters.";
}

/** What the page loads: null = nothing (Off, not the live site, no ID, or the notice words not yet approved). */
export function analyticsSetup(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): AnalyticsSetup | null {
  if (!on(s.siteAnalyticsOn) || env.VERCEL_ENV !== "production") return null;
  const own = parseCookieWords(s.siteCookieWords);
  if (COOKIE_WORD_NAMES.some((k) => !own[k])) return null;
  const id = (v: unknown, re: RegExp) => (re.test(String(v ?? "").trim()) ? String(v).trim() : null);
  const ga4 = id(s.siteGa4Id, GA4_ID);
  const ads = id(s.siteAdsId, ADS_ID);
  const pixel = id(s.siteMetaPixelId, PIXEL_ID);
  const clarity = id(s.siteClarityId, CLARITY_ID);
  if (!ga4 && !ads && !pixel && !clarity) return null;
  const choices = String(s.siteCookieChoicesLabel ?? "").trim();
  return { words: own as CookieWords, ga4, ads, pixel, clarity, choices: choices && !checkChoicesLabel(choices) ? titleCase(choices) : null }; // a link label: Title Case
}

/** The pages it may run on: never Admin or a customer's private links. */
export const analyticsPathOk = (path: string) => !/^\/(admin|pay|paid|invoice|unsubscribe|api)(\/|$)/.test(path);

/**
 * Abraham's open question (Dec 4, 2026): the Privacy Policy line about analytics, ad codes and heat maps. Built
 * around it: "siteAnalyticsPrivacyLine". While the analytics switch is on, the Privacy Policy shows one line about
 * it: the draft below on preview sites only; on the live site only the Owner's own line (empty there = no line).
 */
export const DRAFT_ANALYTICS_PRIVACY_LINE =
  "If you accept cookies on our website, we use tools from Google, Meta or Microsoft to see how our website is used, such as which pages are visited and where people tap, so we can improve it. If you decline, these tools do not load.";
export function analyticsPrivacyLine(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): string | null {
  if (!on(s.siteAnalyticsOn)) return null;
  const own = String(s.siteAnalyticsPrivacyLine ?? "").trim();
  if (env.VERCEL_ENV === "production" && !own) return null;
  return own || DRAFT_ANALYTICS_PRIVACY_LINE;
}
export function checkAnalyticsPrivacyLine(v: string): string | null {
  const t = String(v ?? "");
  return t.length > 400 || /[<>]|\n/.test(t) ? "One paragraph of plain words, up to 400 characters." : null;
}

/**
 * Audit Dec 4: so Abraham can read the cookie notice before approving it. On a preview site, with the switch on, the
 * notice shows (his words, or the draft for any he has not written) and loads nothing: no codes are passed, so Accept
 * only closes it. The live site is unchanged (analyticsSetup).
 */
export function analyticsPreview(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): AnalyticsSetup | null {
  if (!on(s.siteAnalyticsOn) || env.VERCEL_ENV === "production") return null;
  return { words: { ...DRAFT_COOKIE_WORDS, ...parseCookieWords(s.siteCookieWords) }, ga4: null, ads: null, pixel: null, clarity: null, choices: null };
}
