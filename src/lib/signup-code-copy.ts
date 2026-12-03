/** Words for the website text sign-up phone check (no server code here: the page imports this file). */

/** Abraham's words (Nov 30, 2026, 10:16 PM ET, approved, as written): the page after the right code, promotions joined. */
export const PROMO_JOINED_LINE = "Your phone number has successfully joined our promos.";

/**
 * PROPOSED words for the code box, waiting for Abraham's OK (posted to Hark Nov 30, 2026). Not approved yet: do not
 * treat as final. Kept in one place so the approved version replaces them here only.
 */
export const SIGNUP_CODE_WORDS = {
  sentLine: (phone: string) => `We texted a 6-digit code to ${phone}. Enter it below to finish signing up.`,
  label: "Code From Our Text",
  button: "Confirm",
  buttonPending: "Checking...",
  startOver: "Start Over",
  wrong: "That code is not right. Please check the text and try again.",
  expired: "That code has expired. Please press Start Over for a new code.",
  tooManyTries: "Too many wrong tries. Please press Start Over for a new code.",
  tooManyCodes: "Too many codes were sent to this number. Please try again in an hour.",
  notSent: "We could not text a code to this number. Please check the number or call us.",
} as const;

/**
 * Abraham's OK for the code box words above (Hark, Dec 2, 2026: new customer wording goes live only after his yes). Until
 * true, the live site keeps today's one-step sign-up (no code); the preview runs the code check so he can review it.
 * Set to true when he approves the words (or edited words) above.
 */
export const SIGNUP_CODE_WORDS_APPROVED = false;

/** WB-34: the code box words as plain strings (sentLine keeps {phone}), so the page can be given the chosen words. */
export type CodeWords = { sentLine: string; label: string; button: string; buttonPending: string; startOver: string; wrong: string; expired: string; tooManyTries: string; tooManyCodes: string; notSent: string };
export const CODE_WORD_NAMES = ["sentLine", "label", "button", "buttonPending", "startOver", "wrong", "expired", "tooManyTries", "tooManyCodes", "notSent"] as const;
export const DRAFT_CODE_WORDS: CodeWords = { ...SIGNUP_CODE_WORDS, sentLine: SIGNUP_CODE_WORDS.sentLine("{phone}") };

export const fillPhone = (line: string, phone: string) => line.replace("{phone}", phone);

