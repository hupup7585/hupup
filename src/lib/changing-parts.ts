import { PROMPTS, type PromptKey } from "@/lib/ivr/prompts";

/**
 * Changing parts (Abraham's new plan, Dec 2, 2026, section 3H): every kind of part the phone fills in during a call,
 * the rule it follows today, the recording groups it uses, and the lines that use it. Admin only: this page explains
 * and counts; picking or replacing a clip happens in the group's own list (Hotline prompts > slots).
 */
export type PartCategory = {
  name: string;
  rule: string;
  /** recording groups (names in the slot list) this part plays from */
  groups: RegExp;
  /** the {words} in a line's text that this part fills */
  vars: readonly string[];
};

export const PART_CATEGORIES: readonly PartCategory[] = [
  { name: "Numbers", rule: "0 to 20, 30 to 90, hundred and thousand each have a recording; 21 to 99 not ending in zero are one recording each, never joined from two words (279 = two, hundred, seventy nine). Used for prices, totals, quantities, counts, house numbers and keys.", groups: /^Number clips|^Number words 21 to 99/, vars: ["number", "count", "qty", "key", "minutes"] },
  { name: "Money", rule: "\"{N} dollars and {M} cents\"; exactly one is \"dollar\" or \"cent\". Prices before checkout are said without sales tax; tax is said only in box 56.", groups: /^Number clips|^Number words 21 to 99/, vars: ["price", "total", "tax", "delivery", "extra"] },
  { name: "Digits one at a time", rule: "Order numbers, phone numbers (in three groups), voicemail box numbers, unit digits with no unit recording, zip codes other than the six local ones, and the last four digits of a card.", groups: /^Number clips/, vars: ["number", "digits", "last4"] },
  { name: "Item names", rule: "Each rental has a one recording and a two-or-more recording. An item with no recording is said by the live voice by its name, never its database number. Add-ons named with a count (\"500 ocean balls\") are said as named.", groups: /^Rental names|^Laser tag sets/, vars: ["item", "items", "rentals"] },
  { name: "Balloon list names and numbers", rule: "Fixed recordings per balloon: its name clip, its item number clip and its key clip.", groups: /^Booking by item/, vars: ["item", "key"] },
  { name: "Rental types for box 56", rule: "\"for the jumping balloon(s)\", \"for the laser tag set(s)\", \"for the paddle boat(s)\", \"for the paddle boat package(s)\": eight clips.", groups: /^Box 56 rental types/, vars: ["rentals"] },
  { name: "Categories", rule: "The category's spoken name from Admin (bookings and learn menus); the item-taken line uses a fixed singular kind.", groups: /^Browsing|^Key 6/, vars: ["category"] },
  { name: "Dates", rule: "\"Sunday, November twenty-second\": weekday, month and ordinal day, each a recording, with twenty-first to thirty-first one recording each. Closed-day holiday names (Chanukah said \"Hanukkah\", Chol Hamoed said \"Hola moed\") are said by the live voice.", groups: /^Dates and times/, vars: ["date", "pickup", "day", "weekday"] },
  { name: "Times", rule: "\"3:45 PM\" = three, forty five, PM; \"3:05\" = three, oh, five. Used in key 7 hours, the Shabbos greeting and voicemail headers.", groups: /^Dates and times/, vars: ["time", "end"] },
  { name: "Hours", rule: "Key 7 reads the Hours page lines word by word from the number and date recordings, unless a Key 7 recording is on.", groups: /^Dates and times|^Number clips/, vars: [] },
  { name: "Addresses", rule: "House number as an amount; one recording per street; \"unit\" plus the unit's own recording or its digits and letters; \"Blooming Grove\" first where printed that way; town and state as one phrase; the six local zip codes as one recording each, any other zip digit by digit.", groups: /^Streets|^Town|^Address words|^Unit numbers|^Zip codes/, vars: ["street", "town", "address"] },
  { name: "Names", rule: "Directory household names (\"Last, First\") are said by the live Google voice at the Admin name speed; names a caller said or typed are read back in \"I heard\" and \"You typed\".", groups: /^$/, vars: ["name"] },
  { name: "Letters and keypad symbols", rule: "Each letter, dot, dash, underscore and \"basement\" is its own recording.", groups: /^Letters A to Z/, vars: ["value", "text"] },
  { name: "Cart details and totals", rule: "The cart's days, items and subtotal; box 56 says the total with each day's delivery fee and tax.", groups: /^Cart/, vars: ["total", "items"] },
  { name: "Speech-to-text read-backs", rule: "What the caller said is read back by the Google voice (never from recordings).", groups: /^$/, vars: ["value"] },
  { name: "Voice for missing pieces", rule: "A missing clip is said by the live voice (Puck today). The Owner switches for Achird stay as they are (off).", groups: /^$/, vars: [] },
];

/** The phone lines whose text has one of these {words}, by plain name. */
export function linesUsing(vars: readonly string[]): { key: PromptKey; label: string }[] {
  if (!vars.length) return [];
  return (Object.entries(PROMPTS) as [PromptKey, { label?: string; vars?: readonly string[] }][])
    .filter(([, p]) => (p.vars ?? []).some((v) => vars.includes(v)))
    .map(([key, p]) => ({ key, label: p.label ?? key }));
}
