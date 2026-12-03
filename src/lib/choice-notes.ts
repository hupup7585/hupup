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
    link: "One text: the first text with the link to the catalog PDF, no pictures (as today while no PDF is uploaded).",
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
  startJoinMode: { instant: "START and JOIN sign the number up right away (today, Abraham's decision).", yes_confirm: "START and JOIN first ask the customer to reply YES." },
  joinConfirmWhen: { first_time: "The sign-up confirmation text only the first time ever (today).", every_join: "The confirmation text each time the number signs up again." },
  restTextHold: { promos_only: "On Shabbos and Yom Tov only promotions wait; asked-for texts go right away (today).", all: "Every text waits until after Shabbos or Yom Tov, except sign-in codes." },
  stopFooterEvery: { first_text: "The STOP and HELP line on the first text a number gets (today).", every_text: "The STOP and HELP line on every catalog, order and payment link text." },
  emailTagline: { slogan: "Bringing Something Special to Every Occasion (today).", invoice: "The Rental For All Your Occasions (the invoice line).", none: "No tagline under the name." },
  geoOrder: { google_census_osm: "Google (if on), then US Census, then Open Street Map (today).", google_osm_census: "Google (if on), then Open Street Map, then US Census.", census_osm_google: "US Census, then Open Street Map, then Google (if on).", osm_census_google: "Open Street Map, then US Census, then Google (if on)." },
  signInSecondStep: { off: "Password or texted code only (today).", owner: "The Owner is also asked for the authenticator-app code, once set up.", owner_admin: "The Owner and the Secretary are asked for the app code, once set up.", everyone: "Everyone, drivers too, is asked for the app code, once set up." },
  backupHowOften: { weekly: "Once a week, on your backup day (today, your decision).", daily: "Every day that is not Shabbos or Yom Tov." },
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
