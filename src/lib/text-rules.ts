import { getSettings } from "@/lib/settings";

/**
 * New plan item 35 (Abraham, Dec 2, 2026), Messages and triggers > Text rules.
 *
 * Editable (today's values are the defaults, R5):
 *  - orderStopGapDays: the "Reply STOP to opt out." line goes on the first order text and again after this many days
 *    without one (30).
 *  - helpReplyText: the HELP reply words. They must still name Hup Up Attractions, the phone and the email (checked).
 *    Empty = today's reply. Twilio answers the word HELP itself (Advanced Opt-Out), so the same words must also be put
 *    in the Twilio Console to match (shown on the page: Needs Claude to connect); the system uses them for the extra
 *    HELP words below, which Twilio does not know.
 *  - extraStopWords / extraHelpWords / extraNopromoWords: more words that mean the same as STOP, HELP or NOPROMO. Only
 *    words that stop or help can be added: words that sign a number up (START, YES, JOIN) are fixed by law (R7).
 *  - smsCatalogRepeatDays: the catalog by text is sent once per number per this many days (already a setting).
 * Locked (R7): STOP always stops every text; START and JOIN sign up only as the SMS Terms say.
 */
export const RULE_KEYS = ["orderStopGapDays", "helpReplyText", "extraStopWords", "extraHelpWords", "extraNopromoWords"] as const;

/** Words that may never be added as an extra word: the built-in keywords themselves and the sign-up words. */
export const RESERVED_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "START", "UNSTOP", "YES", "HELP", "INFO", "NOPROMO", "JOIN", "CATALOG", "MORE"];

/** One word per line: letters only, 2 to 20 of them, not a built-in keyword, not twice. Null = fine. */
export function checkExtraWords(raw: string, others: string[] = []): string | null {
  const words = splitWords(raw);
  const seen = new Set<string>();
  for (const w of words) {
    if (!/^[A-Z]{2,20}$/.test(w)) return `"${w}": use one word of 2 to 20 letters (no spaces, numbers or signs).`;
    if (RESERVED_WORDS.includes(w)) return `"${w}" is already a keyword and cannot be added here.`;
    if (seen.has(w) || others.includes(w)) return `"${w}" is listed twice. Each word can mean only one thing.`;
    seen.add(w);
  }
  if (words.length > 30) return "Up to 30 extra words.";
  return null;
}

export const splitWords = (raw: string) =>
  String(raw ?? "")
    .split(/[\n,;]+/)
    .map((w) => w.trim().toUpperCase())
    .filter(Boolean);

/** The HELP reply must name the business, the phone and the email, and fit in one text. Null = fine. */
export function checkHelpText(raw: string, email: string): string | null {
  const t = raw.trim();
  if (!t) return null; // empty = today's reply
  if (t.length > 160) return "Keep the HELP reply to 160 characters (one text).";
  if (!/hup up attractions/i.test(t)) return "The HELP reply must name Hup Up Attractions.";
  if (!t.includes("(845) 777-7585")) return "The HELP reply must give the phone number (845) 777-7585.";
  if (!t.includes(email)) return `The HELP reply must give the email ${email}.`;
  if (!/STOP/.test(t)) return "The HELP reply must say how to stop texts (Reply STOP to opt out).";
  if (/[<>{}]/.test(t)) return "Plain words only.";
  return null;
}

export type ExtraKeywords = { stop: string[]; help: string[]; nopromo: string[] };

/** The extra words as saved; a broken list counts as none (the built-in words always work). */
export async function extraKeywords(): Promise<ExtraKeywords> {
  try {
    const s = (await getSettings()) as unknown as Record<string, string>;
    const pick = (k: string) => (checkExtraWords(String(s[k] ?? "")) ? [] : splitWords(String(s[k] ?? "")));
    return { stop: pick("extraStopWords"), help: pick("extraHelpWords"), nopromo: pick("extraNopromoWords") };
  } catch {
    return { stop: [], help: [], nopromo: [] };
  }
}

/** The order-text STOP line gap in days (1 to 90; 30 today). */
export async function orderStopGapDays(): Promise<number> {
  const n = Number((await getSettings()).orderStopGapDays);
  return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 30;
}
