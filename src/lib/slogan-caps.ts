/**
 * New plan CF-1 (Website-First p2, D1 p10: the slogan in capitals), built as a switch by Abraham's rule (Dec 3, 2026,
 * 1:39 PM: "conflicts stays as decided ... and all new options possible in a switch to change with click").
 * Off (today, the capitals style guide): the slogan in Title Case exactly as now. On: the same words in capitals.
 * The words never change, only their capitals; screen readers get the Title Case words (aria-label), so the capitals
 * are not read out letter by letter.
 */
export const sloganCapsOn = (s: Record<string, unknown>) => s.siteSloganCapsOn === true || s.siteSloganCapsOn === "true" || s.siteSloganCapsOn === "on";

export function sloganShown(titleCased: string, s: Record<string, unknown>): { text: string; label?: string } {
  if (!sloganCapsOn(s)) return { text: titleCased };
  return { text: titleCased.toUpperCase(), label: titleCased };
}
