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

/**
 * PH-16 (Dec 2, 2026): the order of the checkout steps after the address. The name and address stay first, as one
 * block (the address lookup can fill in the name, and the delivery price is said when the address is saved); the
 * total (box 56) and payment stay last; the receipt email stays after payment (its words say the payment went through).
 *  "fixed" (default, today): Box 34 then Box 49 (or Box 49 first with the older switch), the Terms inside the total step.
 *  "movable": Box 34 and Box 49 in the Owner's order ("checkoutStepOrder").
 *  "full": Box 34, Box 49 and the Terms in the Owner's order; the Terms are always before payment.
 */
export type MovableStep = "directions" | "sms" | "terms";
export const MOVABLE_STEPS: readonly MovableStep[] = ["directions", "sms", "terms"];

export function checkoutOrder(s: Record<string, unknown> | undefined): MovableStep[] {
  const x = s ?? {};
  const mode = String(x.checkoutOrderMode ?? "fixed");
  if (mode !== "movable" && mode !== "full") return checkoutSteps(x).smsFirst ? ["sms", "directions"] : ["directions", "sms"];
  const allowed: MovableStep[] = mode === "full" ? ["directions", "sms", "terms"] : ["directions", "sms"];
  const asked = String(x.checkoutStepOrder ?? "").split(",").map((t) => t.trim().toLowerCase()).filter((t): t is MovableStep => (allowed as string[]).includes(t));
  const list = [...new Set(asked)];
  for (const a of ["directions", "sms"] as MovableStep[]) if (!list.includes(a)) list.push(a); // a step left out keeps its place at the end
  return list;
}

/** Admin rule: only the step names, each once; locked steps (name, address, total, payment, goodbye) refuse to move. */
export function checkCheckoutStepOrder(v: string): string | null {
  const parts = v.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  const locked = parts.find((p) => ["name", "address", "total", "payment", "pay", "goodbye", "receipt", "email"].includes(p));
  if (locked) return `"${locked}" cannot move: the name and address stay first, the total and payment last, and the receipt email after payment.`;
  const bad = parts.find((p) => !(MOVABLE_STEPS as readonly string[]).includes(p));
  if (bad) return `"${bad}" is not a step that can move. Use directions, sms and terms, separated by commas.`;
  if (new Set(parts).size !== parts.length) return "Each step once.";
  return null;
}
