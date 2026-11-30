import { word } from "@/lib/customer-words";
import { BOOK_TABS } from "@/lib/bookkeeping-tabs";

/** Each Bookkeeping tab's name in the Owner's words (Settings > Wording, Bookkeeping tab names); call loadWords() first.
 * Server only: the side menu (a client screen) gets these from its layout. */
export function bookTabNames(): Record<string, string> {
  return Object.fromEntries(BOOK_TABS.map(([k]) => [k, word(`booktab.${k}`)]));
}
