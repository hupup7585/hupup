/**
 * WB-50 (deep check website, Dec 2, 2026): the SMS Terms page can be locked, since our texting approval lists it.
 *  - editable (today): edited with versions like the other legal pages.
 *  - locked: no draft, publish, Undo or Reset of its text or date; the message says a change needs re-submission.
 *  - confirm: only the Owner, and publishing needs the typed words "Change the texting terms" (any case); Undo and Reset
 *    are refused (publish the old text as a draft instead), so every change passes the typed check.
 */
export const SMS_TERMS_KEYS = ["legalSmsTermsText", "legalSmsTermsDate"] as const;
export const SMS_TERMS_LOCKS = ["editable", "locked", "confirm"] as const;
export type SmsTermsLock = (typeof SMS_TERMS_LOCKS)[number];
export const SMS_TERMS_CONFIRM = "Change the texting terms";

export function smsTermsLock(s: Record<string, unknown>): SmsTermsLock {
  const v = String(s.smsTermsLock ?? "editable");
  return (SMS_TERMS_LOCKS as readonly string[]).includes(v) ? (v as SmsTermsLock) : "editable";
}

const LOCKED =
  "The SMS Terms page is locked: our texting approval lists it, so a change needs re-submission to the carriers. To change it, set SMS Terms lock to editable first (Website: legal pages).";

/** Why this step is refused (null = allowed). step: draft, publish, undo or reset. */
export function smsTermsRefusal(key: string, lock: SmsTermsLock, step: "draft" | "publish" | "undo" | "reset", typed = ""): string | null {
  if (!(SMS_TERMS_KEYS as readonly string[]).includes(key) || lock === "editable") return null;
  if (lock === "locked") return LOCKED;
  if (step === "undo" || step === "reset") return `With SMS Terms lock on confirm, ${step === "undo" ? "Undo" : "Reset"} is off here: save the old text as a draft and publish it with the typed words.`;
  if (step === "publish" && typed.trim().toLowerCase() !== SMS_TERMS_CONFIRM.toLowerCase()) return `Type "${SMS_TERMS_CONFIRM}" to publish a change to the SMS Terms (it needs re-submission to the carriers).`;
  return null;
}

/** The check against the saved lock. */
export async function smsTermsGuard(key: string, step: "draft" | "publish" | "undo" | "reset", typed = ""): Promise<string | null> {
  if (!(SMS_TERMS_KEYS as readonly string[]).includes(key)) return null;
  const { getSettings } = await import("@/lib/settings");
  return smsTermsRefusal(key, smsTermsLock((await getSettings()) as Record<string, unknown>), step, typed);
}
