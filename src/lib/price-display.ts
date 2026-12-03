import { formatMoney } from "@/lib/money";

/**
 * New plan P1-9 (Website-First p4 C, D1 p10 and #683, Customer App p2; Dec 3, 2026): how prices show on the website's
 * item pages and the Items block of the Owner's pages. An open question for Abraham, so every option is built:
 *   switch (the default, today): as the "Your pages: show prices" switch says (off = no price, on = the exact price)
 *   none: never a price
 *   call: "Call for pricing" instead of a price
 *   from: "From" and the price
 *   exact: the exact price
 * "Call for pricing" and "From" are DRAFT words: the live site shows them only once the Owner saved his own words
 * (empty = shown on the preview site only; the live site then shows nothing, as today). The price itself always comes
 * from the server (the catalog), never from the browser.
 */
export const PRICE_DISPLAY_MODES = ["switch", "none", "call", "from", "exact"] as const;
export type PriceDisplayMode = (typeof PRICE_DISPLAY_MODES)[number];
export const DRAFT_PRICE_WORDS = { call: "Call for pricing", from: "From" };

export function priceDisplayMode(s: Record<string, unknown>): PriceDisplayMode {
  const v = String(s.sitePriceDisplay ?? "switch");
  return (PRICE_DISPLAY_MODES as readonly string[]).includes(v) ? (v as PriceDisplayMode) : "switch";
}

/** The line to show for one item, or null for nothing. */
export function priceLine(s: Record<string, unknown>, cents: number, env: Record<string, string | undefined> = process.env): string | null {
  const live = env.VERCEL_ENV === "production";
  const word = (own: unknown, draft: string) => {
    const t = String(own ?? "").trim();
    return t || (live ? null : draft);
  };
  const mode = priceDisplayMode(s);
  // long list A (Dec 3, 2026): an item with no price saved ($0) never shows "$0"; only the call words can show
  if (!(cents > 0) && mode !== "call") return null;
  switch (mode) {
    case "switch":
      return s.sitePageItemPricesOn === true ? formatMoney(cents) : null;
    case "none":
      return null;
    case "exact":
      return formatMoney(cents);
    case "call":
      return word(s.sitePriceCallWords, DRAFT_PRICE_WORDS.call);
    case "from": {
      const w = word(s.sitePriceFromWord, DRAFT_PRICE_WORDS.from);
      return w ? `${w} ${formatMoney(cents)}` : null;
    }
  }
}
