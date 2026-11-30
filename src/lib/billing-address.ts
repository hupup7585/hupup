/*
 * The card's billing address (Abraham, Nov 29, 2026, 8:43 / 8:44 PM): when a card is paid, a box "Billing address is the
 * same as the delivery address" (and in Admin also "... the home address"). Checked: that address is sent to Sola as
 * the billing street, city, state and ZIP. Neither checked: the billing address must be typed before the card page
 * opens. Shared by the browser screens and the server (no database here).
 */
export const BILLING_SAME_AS_DELIVERY = "Billing address is the same as the delivery address";
export const BILLING_SAME_AS_HOME = "Billing address is the same as the home address";
/** Staff only (Admin) */
export const BILLING_EXPLAIN = "Check a box to use that address as the card's billing address. Leave both empty to type a different billing address.";

export type BillingChoice = "delivery" | "home" | "typed";
export type BillingFields = { street?: string; city?: string; state?: string; zip?: string };
export type BillingInput = { choice: BillingChoice } & BillingFields;

/** "99 Nowhere Lane, Unit 2, Monroe, NY 10950" -> street, city, state, zip (anything unclear stays in the street). */
export function splitBillingAddress(address: string | null | undefined): BillingFields {
  const a = (address ?? "").replace(/\s+/g, " ").trim();
  if (!a) return {};
  const parts = a.split(",").map((p) => p.trim()).filter(Boolean);
  const m = /^([A-Za-z]{2}|New York)\s+(\d{5})(?:-\d{4})?$/.exec(parts.at(-1) ?? "");
  if (m && parts.length >= 3) return { street: parts.slice(0, -2).join(", "), city: parts.at(-2), state: m[1].length === 2 ? m[1].toUpperCase() : "NY", zip: m[2] };
  const zip = a.match(/\b(\d{5})\b(?!.*\d{5})/)?.[1];
  return { street: a, ...(zip ? { zip } : {}) };
}

/** A typed billing address: street, city, state (2 letters) and a 5-digit ZIP. Null = fine, else what is missing. */
export function typedBillingProblem(f: BillingFields): string | null {
  const missing: string[] = [];
  if (!f.street?.trim()) missing.push("street");
  if (!f.city?.trim()) missing.push("city");
  if (!/^[A-Za-z]{2}$/.test(f.state?.trim() ?? "")) missing.push("state (2 letters)");
  if (!/^\d{5}$/.test(f.zip?.trim() ?? "")) missing.push("ZIP (5 digits)");
  return missing.length ? `Type the card's billing address first: ${missing.join(", ")}.` : null;
}

/** The fields as Sola gets them (trimmed, the state in capitals). */
export function cleanBilling(f: BillingFields): BillingFields {
  return { street: f.street?.trim() || undefined, city: f.city?.trim() || undefined, state: f.state?.trim().toUpperCase() || undefined, zip: f.zip?.trim() || undefined };
}

/**
 * The card's billing address from the choice: "delivery" and "home" come from the order's and the customer's saved
 * addresses (the server reads them, never the browser's copy); "typed" must be a whole address.
 */
export function resolveBilling(billing: BillingInput | null | undefined, deliveryAddress: string | null, homeAddress: string | null): { choice: BillingChoice; fields: BillingFields } | { problem: string } {
  if (!billing?.choice) return { problem: "Choose the card's billing address first: check a box, or type the billing address." };
  // Deep check Nov 30 W: the fields come from the browser; anything not text counts as empty (a number or object threw)
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  billing = { choice: billing.choice, street: str(billing.street), city: str(billing.city), state: str(billing.state), zip: str(billing.zip) };
  if (billing.choice === "delivery") {
    if (!deliveryAddress?.trim()) return { problem: "This order has no delivery address. Type the card's billing address instead." };
    return { choice: "delivery", fields: cleanBilling(splitBillingAddress(deliveryAddress)) };
  }
  if (billing.choice === "home") {
    if (!homeAddress?.trim()) return { problem: "This customer has no home address saved. Type the card's billing address instead." };
    return { choice: "home", fields: cleanBilling(splitBillingAddress(homeAddress)) };
  }
  const problem = typedBillingProblem(billing);
  if (problem) return { problem };
  return { choice: "typed", fields: cleanBilling(billing) };
}
