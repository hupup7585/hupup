import { ZIP_CODES } from "@/lib/streets";
import { ORANGE_COUNTY_ZIPS } from "@/lib/orange-zips";
import { promptText, type PromptOverrides } from "@/lib/ivr/prompts";
import { heardWords, menuSaysInOrder } from "@/lib/menu-words";

/**
 * New plan 9C item 26 (Abraham, Dec 2, 2026): the towns on the phone's zip menu (addr_zip), set on Phone settings.
 * Today: 1 Monroe 10950, 2 Highland Mills 10930, 3 Chester 10918, 4 Washingtonville 10992, 5 Central Valley 10917,
 * 6 Harriman 10926, 7 another zip. The menu is one line that says each town, its zip and its key, so the Owner's list is
 * used only once that line's words name exactly the list. Only zips with a street list (ZIP_CODES) can be on it; another
 * zip needs its streets first (Needs Claude to Connect).
 */
export const ZIP_MENU_DEFAULT = ["10950", "10930", "10918", "10992", "10917", "10926"];
const DIGIT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const sayZip = (z: string) => z.split("").map((d) => DIGIT[Number(d)]).join(" ");
export const zipTown = (z: string) => ORANGE_COUNTY_ZIPS[z] ?? z;
export function parseZipMenu(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return ZIP_MENU_DEFAULT;
  const list = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  return list.length && list.length <= 8 && list.every((z) => ZIP_CODES.includes(z)) ? list : ZIP_MENU_DEFAULT;
}
const phrase = (z: string, i: number) => `For ${zipTown(z)}, New York, ${sayZip(z)}, press ${i + 1}`;
/** The zip menu's words for this list, in today's pattern: the suggested wording for Abraham to approve. */
export function zipMenuWords(list: string[]): string {
  return [...list.map((z, i) => `${phrase(z, i)}.`), `To enter a different zip code, press ${list.length + 1}.`].join(" ");
}
export const zipMenuNames = (words: string, list: string[]) => menuSaysInOrder(words, list.map(phrase), `different zip code, press ${list.length + 1}`, list.length + 1);
export const zipMenuHeard = (prompts: PromptOverrides): string | null => heardWords(prompts.addr_zip, promptText(prompts, "addr_zip"));
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The keys in use: the Owner's list once the zip menu's words name it, else today's. */
export function zipMenuKeys(settings: Record<string, unknown> | undefined, heard: string | null) {
  const list = parseZipMenu(settings?.phoneZipMenu);
  const live = same(list, ZIP_MENU_DEFAULT) || (heard != null && zipMenuNames(heard, list));
  const use = live ? list : ZIP_MENU_DEFAULT;
  return { list, live, keys: Object.fromEntries(use.map((z, i) => [String(i + 1), z])) as Record<string, string>, other: String(use.length + 1) };
}
