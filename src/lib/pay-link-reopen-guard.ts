/**
 * Phone Line (Dec 3, 2026): the approved phone closing line says the order is held "until two hours after the zman of
 * Mutze Shabbes" and that the link "will open right after Shabbes". Under payLinkReopenRule = next_working_day those
 * words would be wrong, so that option cannot be published (Admin refuses it; the code path stays built and tested)
 * until both of the phone's closing lines for it (Shabbes and Yom Tov, below) have Abraham's approved words.
 */
/** Phone Line (Dec 3, 2026, commit d2e24e54): the Shabbes and the Yom Tov closing lines for this option; both must be approved. */
export const NEXT_WORKING_DAY_PHONE_SLOTS = ["closing_line_nwd", "yt_closing_line_nwd"] as const;

export const NEXT_WORKING_DAY_REFUSAL =
  "Next working day cannot be turned on yet: the phone's closing line still says the link opens right after Shabbos. It unlocks when Abraham approves the phone's closing line for this option. Nothing changed.";

/** True when the phone has an approved closing line for next_working_day. */
export function nextWorkingDayPhoneReady(approvedSlots: ReadonlySet<string> = new Set()): boolean {
  return NEXT_WORKING_DAY_PHONE_SLOTS.every((k) => approvedSlots.has(k));
}

/** The refusal for publishing this value, or null when it may be published. */
export function reopenRuleRefusal(value: unknown, approvedSlots?: ReadonlySet<string>): string | null {
  return value === "next_working_day" && !nextWorkingDayPhoneReady(approvedSlots) ? NEXT_WORKING_DAY_REFUSAL : null;
}
