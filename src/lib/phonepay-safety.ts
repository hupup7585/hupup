/**
 * New plan item 61 (Abraham, Dec 2, 2026): card by phone safety (Sola PhonePay).
 * - Which failed tries email the Owner: the emails that are only news can be turned off; the ones where a charge may
 *   have gone through (wrong amount, could not be confirmed) always go out (locked, rule R7: money).
 * - The card block window: how many hours back the calls with card tries are counted (24 as before).
 * With nothing changed in Admin everything works exactly as before (every email on, 24 hours).
 */

export type FailEmail = "blocked" | "checkFailed" | "oneTryLeft" | "allTriesFailed";

export const FAIL_EMAILS: { key: FailEmail; label: string; help: string }[] = [
  { key: "blocked", label: "A Number Is Blocked from Card by Phone", help: "A caller number reached the limit of calls with card tries and is now blocked." },
  { key: "checkFailed", label: "Sola Could Not Be Checked", help: "A try ended but Sola could not be looked at, so the result is unknown until you look." },
  { key: "oneTryLeft", label: "One Try Left", help: "The card did not go through and the caller has one more try on this call." },
  { key: "allTriesFailed", label: "Every Try on a Call Failed", help: "Every card try on the call was declined and the call ended. (If the last try could not be confirmed, this email always goes.)" },
];

/** Always emailed, never switchable (a charge may have been taken). Shown on the page as locked. */
export const LOCKED_EMAILS = [
  "A wrong amount was charged (it is voided and you are told what happened)",
  "A payment could not be confirmed for certain (a charge may have gone through)",
  "Every try on a call failed and the last one could not be confirmed",
  "A caller paid by phone but the payment was not found",
];

/** Locked lookup rules (R7), shown on the page with why. */
export const LOCKED_LOOKUP_RULES = [
  "A payment counts only when Sola shows an approved charge of exactly the order total, made during this call's try.",
  "A charge already used for another order or another try never counts again.",
  "A charge of a different amount never counts as payment; it is voided and you are emailed.",
  "When two charges could match, nothing is marked paid; you are emailed to check.",
  "No card number is ever heard, recorded or kept by us.",
  // the Sola listening helper (Abraham, Dec 3, 2026): its money rules, shown here and never changed in Admin (R7)
  "The Sola listening helper hears only Sola's side of the call. Key presses (the card digits) are taken out before anything is turned into words, and nothing is recorded.",
  "A try paid on Sola's spoken approval is always checked again against Sola's own report. A mismatch emails you; this check never voids, refunds or charges.",
  "The silence check never hangs up a call. It only checks Sola's record again; a stuck call ends at the normal call time limit.",
];

const KEYS = FAIL_EMAILS.map((e) => e.key) as string[];

/** The emails turned off, stored as a comma list ("" = every email on, as before). */
export function emailsOff(raw: unknown): Set<FailEmail> {
  return new Set(
    String(raw ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => KEYS.includes(x)) as FailEmail[],
  );
}

export function failEmailOn(s: Record<string, unknown>, key: FailEmail): boolean {
  return !emailsOff(s.phonePayEmailsOff).has(key);
}

/** Reads the setting itself (for code that has no settings at hand). */
export async function failEmailOnNow(key: FailEmail): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return failEmailOn((await getSettings()) as never, key);
}

export const BLOCK_HOURS_DEFAULT = 24;

/** Hours back the calls with card tries are counted (1 to 168; anything else is 24, as before). */
export function blockHoursOf(s: Record<string, unknown>): number {
  const n = Math.floor(Number(s.phonePayBlockHours));
  return Number.isFinite(n) && n >= 1 && n <= 168 ? n : BLOCK_HOURS_DEFAULT;
}

export async function blockHoursNow(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  return blockHoursOf((await getSettings()) as never);
}

export const SAFETY_PAGE_KEYS = ["phonePayEmailsOff", "phonePayBlockHours", "phonePaySolaNoResultMinutes", "unconfirmedTryAgainEnding"];

/** The Sola PhonePay main form's Undo (R6). Left out (R7, locked): card by phone on, Stripe, every caller, the paid helper. */
export const PHONEPAY_UNDO_KEYS = [
  "phonePayTriesPerCall", "phonePayCallsPerDay", "phonePayDeclineHangupSeconds", "phonePaySilenceSeconds",
  "solaPhonePayNumber", "solaPhonePayBackup", "solaPhonePayDigits", "solaPhonePayCustomDigits", "solaPhonePayCustomCapCents", "paymentTestNumbers",
];
