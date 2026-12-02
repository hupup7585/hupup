import { CATALOG_ENDINGS, validDomain } from "@/lib/ivr/catalog-keys";
import { promptText, type PromptOverrides } from "@/lib/ivr/prompts";
import { heardWords, menuSaysInOrder } from "@/lib/menu-words";

/**
 * New plan 9C item 27 (Abraham, Dec 2, 2026): the email endings on the keypad (key 8, catalog by email), set on Phone
 * settings. Today: 1 gmail.com, 2 outlook.com, 3 yahoo.com, 4 icloud.com, 5 another ending. The ending menu is one line
 * (catalog_ending) that says each ending and its key, so the Owner's list is used only once the words that line plays
 * name exactly these endings and keys (new words approved by Abraham in Hotline Prompts). Until then today's keys stay.
 */
export const ENDINGS_DEFAULT = Object.values(CATALOG_ENDINGS);
export const ENDINGS_MAX = 8; // keys 1 to 8, the next key for another ending
export function parseEndings(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return ENDINGS_DEFAULT;
  const list = [...new Set(raw.split(/[\n,]+/).map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
  return list.length && list.length <= ENDINGS_MAX && list.every(validDomain) ? list : ENDINGS_DEFAULT;
}
export const spokenEnding = (d: string) => d.replace(/\./g, " dot ");
/** The ending menu's words for this list, in today's pattern: the suggested wording for Abraham to approve. */
export function endingMenuWords(list: string[]): string {
  return ["Now choose the ending.", ...list.map((d, i) => `For at ${spokenEnding(d)}, press ${i + 1}.`), `For a different ending, press ${list.length + 1}.`].join(" ");
}
/** True when these words say every ending of the list with its key, in order, and the key for another ending. */
export function menuNames(words: string, list: string[]): boolean {
  return menuSaysInOrder(words, list.map((d, i) => `at ${spokenEnding(d)}, press ${i + 1}`), `different ending, press ${list.length + 1}`, list.length + 1);
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The keys in use: the Owner's list once the ending menu's words name it, else today's. */
export function endingKeys(settings: Record<string, unknown> | undefined, heardWords: string | null) {
  const list = parseEndings(settings?.phoneEmailEndings);
  const live = same(list, ENDINGS_DEFAULT) || (heardWords != null && menuNames(heardWords, list));
  const use = live ? list : ENDINGS_DEFAULT;
  return { list, live, keys: Object.fromEntries(use.map((d, i) => [String(i + 1), d])) as Record<string, string>, other: String(use.length + 1) };
}
/** The words the ending menu (catalog_ending) plays (see heardWords). */
export const endingMenuHeard = (prompts: PromptOverrides): string | null => heardWords(prompts.catalog_ending, promptText(prompts, "catalog_ending"));
