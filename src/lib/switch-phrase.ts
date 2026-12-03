import { titleCase } from "@/lib/title-case";

/**
 * WB-42 (open question Q42, Dec 2, 2026): how the typed safety words for sensitive switches are shown. "caps" (today):
 * TURN ON CALL RECORDING. "title": Turn on Call Recording (the capitals style guide). Typing is accepted in any case
 * either way (already so: the check compares in capitals).
 */
export function shownPhrase(phrase: string, style: unknown): string {
  return style === "title" ? titleCase(phrase.toLowerCase()) : phrase;
}
