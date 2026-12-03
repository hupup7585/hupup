/**
 * WB-34 (deep check website, Dec 2, 2026): the text sign-up code box, chosen in Admin (setting signupCodeMode).
 *  - today (default): the live site keeps today's open sign-up (no code check) until SIGNUP_CODE_WORDS_APPROVED; the
 *    preview and tests run the code check with the draft words, as before.
 *  - draft: the code check runs on the live site too, with the draft words (signup-code-copy.ts).
 *  - own: the code check runs with Abraham's own words (signupCodeOwnWords, one "name: words" per line; a name left out
 *    keeps the draft words). Empty own words = as today.
 *  - off: the homepage Stay Informed sign-up box is hidden on the live site until the words are approved (the Text
 *    Updates page, catalog and order texts are unaffected).
 */
import { CODE_WORD_NAMES, DRAFT_CODE_WORDS, type CodeWords } from "@/lib/signup-code-copy";
export { CODE_WORD_NAMES, DRAFT_CODE_WORDS, fillPhone, type CodeWords } from "@/lib/signup-code-copy";

export const SIGNUP_CODE_MODES = ["today", "draft", "own", "off", "yes"] as const; // yes: decided item W18 (signup-yes.ts)
export type SignupCodeMode = (typeof SIGNUP_CODE_MODES)[number];

export function signupCodeMode(s: Record<string, unknown>): SignupCodeMode {
  const v = String(s.signupCodeMode ?? "today");
  return (SIGNUP_CODE_MODES as readonly string[]).includes(v) ? (v as SignupCodeMode) : "today";
}

/** Parses "name: words" lines; unknown names are ignored. */
export function parseOwnCodeWords(text: string): Partial<CodeWords> {
  const out: Partial<CodeWords> = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (CODE_WORD_NAMES as readonly string[]).includes(m[1])) out[m[1] as keyof CodeWords] = m[2];
  }
  return out;
}

/** Admin check for the own words: known names only, and the sent line keeps {phone}. */
export function checkOwnCodeWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const line of t.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m || !(CODE_WORD_NAMES as readonly string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${CODE_WORD_NAMES.join(", ")}.`;
    if (m[2].length > 200) return "Keep each line under 200 letters.";
  }
  const own = parseOwnCodeWords(t);
  if (own.sentLine !== undefined && !own.sentLine.includes("{phone}")) return "The sentLine must keep {phone} (where the number goes).";
  return null;
}

const hasOwn = (s: Record<string, unknown>) => Object.keys(parseOwnCodeWords(String(s.signupCodeOwnWords ?? ""))).length > 0;

/** The mode in force: own with no own words counts as today. */
export function effectiveCodeMode(s: Record<string, unknown>): SignupCodeMode {
  const m = signupCodeMode(s);
  return m === "own" && !hasOwn(s) ? "today" : m;
}

/** The code box words for this mode (draft words, or own words over them). */
export function codeWordsFor(s: Record<string, unknown>): CodeWords {
  return effectiveCodeMode(s) === "own" ? { ...DRAFT_CODE_WORDS, ...parseOwnCodeWords(String(s.signupCodeOwnWords ?? "")) } : DRAFT_CODE_WORDS;
}

/** Whether the code check runs: as before (preview, tests, approved), or the Owner turned it on (draft or own). */
export function codeCheckOn(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env, approved: boolean): boolean {
  if (approved || env.VERCEL_ENV !== "production") return true;
  const m = effectiveCodeMode(s);
  return m === "draft" || m === "own";
}

/** The homepage sign-up box is hidden (live site only; the preview keeps it so it can be reviewed). */
export function stayBoxHidden(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "production" && signupCodeMode(s) === "off";
}

/** Server helpers reading the settings. */
export async function signupCodeOn(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const { SIGNUP_CODE_WORDS_APPROVED } = await import("@/lib/signup-code-copy");
  if (SIGNUP_CODE_WORDS_APPROVED || env.VERCEL_ENV !== "production") return true;
  const { getSettings } = await import("@/lib/settings");
  return codeCheckOn((await getSettings()) as Record<string, unknown>, env, false);
}
export async function codeWordsNow(): Promise<CodeWords> {
  const { getSettings } = await import("@/lib/settings");
  return codeWordsFor((await getSettings()) as Record<string, unknown>);
}
