/**
 * New plan 9C item 25 (Abraham, Dec 2, 2026): checkout steps on the phone that the Owner can switch off, on Phone
 * settings > Checkout Steps. Defaults are today's (all on). The other steps stay as they are, with the reason shown
 * on that page (the law, money and the order record need them; their order needs Claude to connect).
 */
const on = (v: unknown) => !(v === false || v === "false");
export function checkoutSteps(s: Record<string, unknown> | undefined) {
  const x = s ?? {};
  return {
    /** Box 34, the delivery instructions question (never skipped while it offers the Setup service) */
    directions: on(x.phoneCheckoutDirectionsOn),
    /** Box 56, "That includes ..." after the total */
    breakdown: on(x.phoneCheckoutBreakdownOn),
    /** the address lookup by phone number (only where the directory lookup may run) */
    lookup: on(x.phoneAddressLookupOn),
    /** Deep audit (item 25, "the unit question required or not"): on (today) = an address with units in the directory
        must type a unit; off = it gets the approved "has a unit number, press 1; if not, press 2" question */
    unitRequired: on(x.phoneUnitRequiredOn),
    /** Audit (item 25, the order of the steps): the order texts question (Box 49) before the delivery instructions
        (Box 34); off (default) = Box 34 first, as today */
    smsFirst: x.phoneCheckoutSmsFirst === true || x.phoneCheckoutSmsFirst === "true",
  };
}
