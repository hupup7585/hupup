/**
 * New plan 3G item 1d (Abraham, Dec 2, 2026): screens that move on when the caller presses no key, instead of playing
 * the screen again. Read from the call flow as it is today (on silence Twilio goes on to the step after the key wait);
 * tests/plan-3g-no-key-moves.test.ts pins each one to its line in src/lib/ivr/flow.ts so this list cannot drift.
 * Shown on the Phone screens page only; nothing here changes the phone line.
 */
export type NoKeyMove = { to: string; words: string; setting?: string };

export const NO_KEY_MOVES_ON: Record<string, NoKeyMove> = {
  "added-second": { to: "added-menu", words: "moves on to the keep-shopping line (box 25)" },
  "resume-added": { to: "resume-items", words: "moves on to the next item to add back" },
  directions: { to: "sms-consent", words: "skips the delivery instructions and moves on to the order texts question (box 49)" },
  "cs-closed": { to: "voicemail", words: "moves on to the tone, to leave a message" },
  "phonepay-go": { to: "phonepay-go", words: "moves on to the card payment line (box 140)" },
  "pay-choice": { to: "pay-choice-answer", words: "moves on to a payment link, or the card if set so", setting: "phonePayChoiceNoKey" },
  "pay-approved": { to: "pay-approved-text", words: "moves on to the next line after the approval (box 35)" },
  "promo-consent": { to: "goodbye", words: "moves on to the goodbye, with no change" },
  hours: { to: "menu", words: "after the hours lines, goes on to the main menu (this screen does not wait for a key)" },
};
