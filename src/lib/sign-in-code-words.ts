import { BUSINESS_NAME } from "@/lib/config";

/**
 * O-07 (deep check, Dec 2, 2026): the words of the staff sign-in code (text, email subject and email body) can be
 * changed in All Settings > Sign-in. Blank = today's words. A changed wording must keep {code} (and {minutes} in the
 * text and email body), so a code can never go out without the code or without its expiry. Staff only.
 */
export const CODE_WORD_KEYS = ["signInCodeTextWords", "signInCodeEmailSubject", "signInCodeEmailWords"] as const;
export type CodeWordKey = (typeof CODE_WORD_KEYS)[number];

export const CODE_WORDS_TODAY: Record<CodeWordKey, string> = {
  signInCodeTextWords: `${BUSINESS_NAME} staff sign-in code: {code}. It expires in {minutes} minutes. If you didn't request it, ignore this message.`,
  signInCodeEmailSubject: `${BUSINESS_NAME} sign-in code: {code}`,
  signInCodeEmailWords: `${BUSINESS_NAME} staff sign-in code: {code}\n\nIt expires in {minutes} minutes. If you didn't request it, ignore this email.`,
};
const NEEDS: Record<CodeWordKey, string[]> = {
  signInCodeTextWords: ["{code}", "{minutes}"],
  signInCodeEmailSubject: ["{code}"],
  signInCodeEmailWords: ["{code}", "{minutes}"],
};

export function checkCodeWords(key: CodeWordKey, v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const missing = NEEDS[key].filter((p) => !t.includes(p));
  if (missing.length) return `Keep ${missing.join(" and ")} in the words (the code${missing.includes("{minutes}") ? " and how long it lasts" : ""} goes there).`;
  const unknown = [...t.matchAll(/\{[^}]*\}/g)].map((m) => m[0]).filter((p) => p !== "{code}" && p !== "{minutes}");
  if (unknown.length) return `Only {code} and {minutes} can be filled in; remove ${unknown.join(", ")}.`;
  if (key === "signInCodeTextWords" && t.length > 300) return "Keep the text under 300 characters.";
  return null;
}

/** The words to send: the Owner's (when set and valid) or today's, with the code and minutes filled in. */
export function codeWords(key: CodeWordKey, saved: unknown, code: string, minutes: number): string {
  const s = String(saved ?? "").trim();
  const words = s && !checkCodeWords(key, s) ? s : CODE_WORDS_TODAY[key];
  return words.replaceAll("{code}", code).replaceAll("{minutes}", String(minutes));
}

export async function loadCodeWords(key: CodeWordKey, code: string, minutes: number): Promise<string> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return codeWords(key, ((await getSettings()) as unknown as Record<string, unknown>)[key], code, minutes);
  } catch {
    return codeWords(key, "", code, minutes);
  }
}
