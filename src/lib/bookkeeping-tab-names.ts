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

/**
 * Decided item B1 alternative: in the simple view (Books Options, Bookkeeping View), the tabs left out have no name here,
 * so the side menu leaves them out. The full view (decided, Nov 8, 2026) gives every tab its name.
 */
export async function bookTabNamesForMenu(): Promise<Record<string, string>> {
  const names = bookTabNames();
  const { booksOptionNow } = await import("@/lib/books-options");
  if ((await booksOptionNow("booksSimpleMode").catch(() => "")) !== "simple") return names;
  const { SIMPLE_BOOK_TABS } = await import("@/lib/bookkeeping-tabs");
  return Object.fromEntries(Object.entries(names).map(([k, v]) => [k, SIMPLE_BOOK_TABS.includes(k) ? v : ""]));
}
