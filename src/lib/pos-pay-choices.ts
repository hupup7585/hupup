/**
 * New booking's payment choices (settings plan, step 4: "the payment choices, switch each"). Every choice is on unless
 * the Owner switched it off in the "Payment choices" box on New booking (the setting posPayChoicesOff holds the
 * switched-off choices, one per line). At least one choice always stays on. No database here: the form uses it too.
 */
export const POS_PAY_CHOICES = [
  ["cash", "Cash"],
  ["check", "Check"],
  ["card", "Credit or debit card"],
  ["later", "Pay on delivery"],
  ["link", "Send payment link by text"],
  ["hold", "Put on hold"],
] as const;
export type PosPayChoice = (typeof POS_PAY_CHOICES)[number][0];
const KEYS = POS_PAY_CHOICES.map(([k]) => k) as readonly string[];

/** The switched-off choices from the setting's text (unknown names ignored; if every choice is off, none is). */
export function posPayChoicesOff(value: unknown): PosPayChoice[] {
  const off = [...new Set(String(value ?? "").split("\n").map((s) => s.trim()).filter((k): k is PosPayChoice => KEYS.includes(k)))];
  return off.length >= KEYS.length ? [] : off;
}
