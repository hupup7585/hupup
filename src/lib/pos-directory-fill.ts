import { householdName } from "@/lib/household-name";

/** The three booking fields a picked Directory entry fills (B7, Abraham, Nov 30, 2026, 8:08 PM): the phone, the name
 * last name first (B6, as householdName()) and the full delivery address (house, street, unit, town, NY, zip). An
 * entry with no phone keeps the phone already typed. */
export function fillFromDirectory<F extends { name: string; phone: string; address: string }>(
  form: F,
  hit: { lastName: string; firstName: string; phone: string | null; address: string },
  phoneShown: (e164: string) => string,
): F {
  return { ...form, name: householdName(hit), phone: hit.phone ? phoneShown(hit.phone) : form.phone, address: hit.address };
}
