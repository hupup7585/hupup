/** The household name as the directory has it, last name first ("Schwartz, Avram"); last name only = just the last name.
 * No database import, so the New Booking form (a client screen) uses the same rule (B6, Dec 1, 2026). */
export function householdName(e: { lastName: string; firstName: string }): string {
  return [e.lastName.trim(), e.firstName.trim()].filter(Boolean).join(", ");
}
