/*
 * Deep check addenda 2 and 3 (Abraham, Dec 2, 2026, 10:49 and 10:50 PM ET): every choice of a switch or selector shows
 * in Admin (All Settings) with a plain label and a one-line note of what it does; the choice on now and the default are
 * marked. Notes per setting and choice live here; a setting without its own notes gets a plain fallback.
 */
export const CHOICE_NOTES: Record<string, Record<string, string>> = {
  catalogTextMode: {
    series: "The first text alone, then each catalog picture as its own text with its words (today).",
    one_message: "The first text with as many pictures as fit in one picture text (10 pictures, 5 MB); the rest follow one by one.",
    first_two: "The first text, then only the first two pictures.",
    first_text_only: "Only the first text, with no pictures.",
    pictures_only: "Only the pictures with their words, without the first text.",
  },
  catalogJoinInvite: {
    none: "No JOIN invite with the catalog (today).",
    appended: "The invite words at the end of the first catalog text, once per number.",
    separate: "The invite as its own text after the catalog, once per number.",
    appended_and_order: "At the end of the first catalog text, and also the JOIN invitation after an order.",
    separate_and_order: "As its own text after the catalog, and also the JOIN invitation after an order.",
    after_order: "Nothing with the catalog; only the JOIN invitation after an order (Campaigns switch).",
  },
  payBreakdownPickupLine: {
    kept: "Each rental day shows its pickup date in brackets (today).",
    removed: "Only the rental day is shown; the pickup sentence at the end stays.",
    custom: "Your own words with {date} after each day (the words below, once approved).",
  },
  autoReplyTestWindow: {
    test: "While texts go to test numbers only, auto-replies go to test numbers only (today).",
    send: "Auto-replies go to everyone who texted the keyword, even in the test window.",
  },
  zoneSameChargeEmail: {
    send: "Email the Owner about another delivery zone even when the charge is the same (today).",
    skip: "No email when the right charge is the same; the order is still marked for staff.",
  },
};

/** The note for one choice of a setting: its own note, else one read from the label, else a plain fallback. */
export function choiceNote(key: string, choice: string, label = ""): string {
  const own = CHOICE_NOTES[key]?.[choice];
  if (own) return own;
  if (choice === "true" || choice === "on") return "On: the setting works as described above.";
  if (choice === "false" || choice === "off") return "Off: the setting is not used.";
  // "(a = today, b, c)" in the label: the choice named "today" is today's way
  const m = label.match(/\(([^)]*)\)/);
  if (m && new RegExp(`\\b${choice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*today`).test(m[1])) return "Works as today.";
  return `Uses "${choice.replace(/_/g, " ")}" for this setting.`;
}
