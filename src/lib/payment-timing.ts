/**
 * Payments deep check (Dec 2, 2026) item 16: the payment timing values in one place, editable in Admin > Payments.
 * Each default is today's value; a saved value that is not a whole number, or is outside its safe range, is ignored and
 * today's value is used. The values are read from the last settings load (getSettings remembers them here), so code
 * that cannot wait for the database still gets the Admin value.
 */
export const PAYMENT_TIMING = {
  payCheckBudgetMs: { def: 9_000, min: 3_000, max: 14_000, label: "Card Try Check: Time Budget (ms)", what: "How long the check of a card try in Sola may take while the caller waits (Twilio gives a step 15 seconds)." },
  payAnswerBudgetMs: { def: 12_000, min: 5_000, max: 14_500, label: "Card Try Answer: Time Budget (ms)", what: "The whole time a card try step may take before the caller hears the answer." },
  payVoidTimeoutMs: { def: 5_000, min: 1_000, max: 10_000, label: "Sola Void: Wait for Answer (ms)", what: "How long a void request to Sola may take before it counts as not answered (the Owner is told)." },
  payEndLegWaitMs: { def: 3_000, min: 0, max: 10_000, label: "End the Payment Call Leg: Wait (ms)", what: "How long the line waits for the payment call leg to end before moving on." },
  payDialTimeoutSeconds: { def: 30, min: 10, max: 60, label: "Sola Phone Line: Ring Time (seconds)", what: "How long Sola's phone payment line may ring before it counts as not answered." },
  payDialTimeLimitSeconds: { def: 900, min: 300, max: 3_600, label: "Sola Phone Line: Longest Call (seconds)", what: "The longest a caller may stay on Sola's phone payment line." },
  payWatchStopMinutes: { def: 16, min: 5, max: 60, label: "Card Try Watch: Stop After (minutes)", what: "How long an open card try is watched in Sola before the watch stops." },
  payPreviousTrySlackSeconds: { def: 5, min: 0, max: 30, label: "Card Try: Gap Before the Previous Try (seconds)", what: "A charge this many seconds before a try ended still counts for that try (clock differences)." },
  payTryLookbackHours: { def: 48, min: 12, max: 168, label: "Card Tries: Look Back (hours)", what: "How far back card tries are looked at for unclear charges, hang-up checks and carts on hold." },
  payCheckFailedWindowMinutes: { def: 60, min: 10, max: 240, label: "Sola Could Not Be Checked: Window (minutes)", what: "Earlier tries of the same order that Sola could not check, within this many minutes, are looked at again." },
  stripePayMaxTries: { def: 3, min: 1, max: 3, label: "Stripe Backup: Card Tries per Hand-off", what: "How many card tries the Stripe backup keypad allows per hand-off (never more than 3)." },
  stripePayCardWaitSeconds: { def: 10, min: 5, max: 30, label: "Stripe Backup: Wait for Card Keys (seconds)", what: "How long the Stripe backup keypad waits for each card detail." },
  stripePayRetryWaitSeconds: { def: 8, min: 3, max: 20, label: "Stripe Backup: Wait for Try Again Key (seconds)", what: "How long the Stripe backup waits for key 1 or 2 after a declined card." },
  paySolaNoticeAlertMinutes: { def: 60, min: 10, max: 1_440, label: "Refused Sola Notice: Email at Most Every (minutes)", what: "A refused Sola payment notice emails the Owner at most once in this many minutes (every notice is still logged)." },
} as const;
export type PaymentTimingKey = keyof typeof PAYMENT_TIMING;

/** The settings defaults (text, like every whole-number setting). */
export const PAYMENT_TIMING_DEFAULTS = Object.fromEntries(Object.entries(PAYMENT_TIMING).map(([k, v]) => [k, String(v.def)])) as Record<PaymentTimingKey, string>;

let snapshot: Record<string, unknown> = {};
/** Called by getSettings with every load. */
export function rememberPaymentTiming(s: Record<string, unknown>) {
  snapshot = s;
}

/** The Admin value for `key`, or today's value when it is empty, not a whole number or out of range. */
export function paymentTiming(key: PaymentTimingKey, s: Record<string, unknown> = snapshot): number {
  const spec = PAYMENT_TIMING[key];
  const raw = s[key];
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= spec.min && n <= spec.max ? n : spec.def;
}
