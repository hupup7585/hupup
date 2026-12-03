/**
 * WB-35 (deep check website, Dec 2, 2026): Twilio's own automatic reply to START and JOIN (Advanced Opt-Out, set in the
 * Twilio console) still says "reply YES". The app cannot change the console: this choice records what the console
 * should say and shows the exact text to paste there (a step for Hark or Abraham). The app's own confirmation is sent
 * once per number for good (seasonal-confirm.ts) whatever is chosen.
 *  - console (today): the console reply is left as it is.
 *  - approved: the console reply becomes Abraham's approved sign-up confirmation (Nov 29, 2026, the four parts).
 *  - short: a shorter shared reply for START and JOIN (draft, not approved yet).
 *  - app: the console reply is turned off; only the app's confirmation goes (first time ever only).
 */
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

export const START_REPLY_MODES = ["console", "approved", "short", "app"] as const;
export type StartReplyMode = (typeof START_REPLY_MODES)[number];
/** Draft for Abraham's review: not approved. */
export const START_REPLY_SHORT_DRAFT = "Hup Up Attractions: You are signed up for our texts. Up to 5 offers a year. Message and data rates may apply. Reply HELP for help, STOP to cancel.";

export function startReplyMode(s: Record<string, unknown>): StartReplyMode {
  const v = String(s.startReplyMode ?? "console");
  return (START_REPLY_MODES as readonly string[]).includes(v) ? (v as StartReplyMode) : "console";
}

/** What to do in the Twilio console for the choice (shown on Text rules). */
export function startReplyConsoleStep(mode: StartReplyMode): { step: string; text: string | null; draft: boolean } {
  if (mode === "approved") return { step: "In the Twilio console (Messaging Service > Opt-Out Management), set the START and JOIN reply to exactly:", text: WEBSITE_PROMO_SIGNED_UP_SMS, draft: false };
  if (mode === "short") return { step: "Draft, not approved yet. Once Abraham approves it, set the START and JOIN reply in the Twilio console to:", text: START_REPLY_SHORT_DRAFT, draft: true };
  if (mode === "app") return { step: "In the Twilio console, turn off the START and JOIN reply. The app's own confirmation goes once per number.", text: null, draft: false };
  return { step: "No change: the Twilio console reply stays as it is today.", text: null, draft: false };
}
