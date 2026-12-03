/**
 * New plan WF-21 (Website-First p6, spec plan item 6): the Admin switch uniformTenMinutePaymentHold, Off to start.
 *
 * While it is On, every hold created by a payment step lasts exactly 10 minutes: the phone payment link, the Admin
 * payment link (New booking, Send payment link, Charge card) and a website order's link, whatever the hold minutes
 * settings say (phoneLinkHoldMinutes, adminLinkHoldMinutes, websiteLinkHoldMinutes, websiteHoldMode). Opening the link
 * adds nothing (today it adds nothing either: the one-time 4 minutes on first opening were replaced on Nov 30, 2026 by
 * the start-paying minutes, keepHoldWhileActive only notes the time). The phone cart (not a payment step,
 * timerCartHoldMinutes) and a staff hold are unchanged. Off = exactly today.
 *
 * Question for Abraham (not decided, so behavior is unchanged): should the Shabbos / Yom Tov hold-over of links sent
 * before the cut-off (holdSentLinksOverShabbes, src/lib/payments-closed.ts) and the customer's own extras after the hold
 * started (start paying, add minutes, declined card) still apply while this switch is On? Today they still do.
 *
 * Pure helpers only (no database), so tests and the settings list can use them; the settings are read at call time.
 */
export const UNIFORM_PAYMENT_HOLD_MINUTES = 10;

export function uniformPaymentHoldOn(s: Record<string, unknown> | null | undefined): boolean {
  return s?.uniformTenMinutePaymentHold === true || s?.uniformTenMinutePaymentHold === "true";
}
