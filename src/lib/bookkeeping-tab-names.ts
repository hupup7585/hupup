import { word } from "@/lib/customer-words";
import { BOOK_TABS } from "@/lib/bookkeeping-tabs";

/** Each Bookkeeping tab's name in the Owner's words (Settings > Wording, Bookkeeping tab names); call loadWords() first.
 * Server only: the side menu (a client screen) gets these from its layout. */
export function bookTabNames(): Record<string, string> {
  return Object.fromEntries(BOOK_TABS.map(([k]) => [k, word(`booktab.${k}`)]));
}

/**
 * Books deep check B-26 (Dec 3, 2026): the name of a kind of entry and of a payment method (Settings, Wording,
 * Bookkeeping words; today's names to start). Call loadWords() first on the page or download.
 */
export function bookKindName(kind: string): string {
  try {
    return word(`bookkind.${kind}`);
  } catch {
    return kind;
  }
}
export function bookMethodName(method: string | null | undefined): string {
  try {
    return word(`bookmethod.${method ?? "other"}`);
  } catch {
    return method || "Other";
  }
}
