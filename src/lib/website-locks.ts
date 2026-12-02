/**
 * Website plan rule R7 (Abraham, Dec 2, 2026: "locks shown with the reason"): the parts of the website that Admin
 * does not let anyone change, each with the reason, shown on Admin > Website. Staff-facing wording only.
 */
export type WebsiteLock = { what: string; why: string };

export const WEBSITE_LOCKS: readonly WebsiteLock[] = [
  {
    what: "The Text Updates sign-up form: its field names, the two checkboxes and their consent words",
    why: "The texting approval (A2P registration) was granted for these exact words. Changing them needs a new approval from the texting provider first.",
  },
  {
    what: "The text message terms page link, the Privacy Policy link and the Text Updates link in the footer",
    why: "The texting approval needs them on every page.",
  },
  {
    what: "The top of the home page stays first and on; Stay Informed stays last",
    why: "The top holds the page's main heading and Call to Book; Stay Informed holds the sign-up that the texting approval checks.",
  },
  {
    what: "Middletown on any website page",
    why: "Middletown is served but never shown on the public website (Abraham's rule). Every website text box refuses it.",
  },
  {
    what: "The Terms and Conditions headings in capitals",
    why: "They are stored word for word with every accepted Terms version, so changing them needs a new Terms version: Abraham decides.",
  },
  {
    what: "The phone number on the crash screen (the page shown when the website has an error)",
    why: "That screen cannot read Admin, so it always shows the hotline (845) 777-7585.",
  },
  {
    what: "Colors that are hard to read",
    why: "Every pair of text and background colors must be easy to read (at least 4.5 to 1); Admin refuses colors below that.",
  },
  {
    what: "Text message terms page text without STOP, HELP, message and data rates, or message frequency",
    why: "The texting approval checks the page for these; Admin refuses text that leaves any of them out.",
  },
  {
    what: "Privacy Policy text without the promise that text sign-up data will not be shared with any third parties",
    why: "The texting approval checks the Privacy Policy for it; Admin refuses text that leaves it out.",
  },
  {
    what: "More than 8 links in the menu",
    why: "The menu keeps up to 8 links so it fits on one line on a computer. Your own pages set to menu are added after the menu links while there is room; a page past that still works at its own address and in Google, it is only left out of the menu.",
  },
  {
    what: "Two pages with the same title in Google",
    why: "Each page needs its own title for Google; Admin refuses a title another page already has.",
  },
];
