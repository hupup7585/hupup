/**
 * Feature register A599 (read-only users, Dec 3, 2026): the Owner can give a sign-in "look only". With the Owner's
 * switch readOnlyUsersOn (Off to start = today), a person whose role or own ticks (Staff > Roles) include
 * "action:readOnly" can open every screen their other ticks allow, but every button press (a Next.js server action)
 * is refused on the server before it runs. The Owner is never look-only. Off: the tick does nothing, as today.
 * Admin words only; nothing is shown to customers.
 */
export const READ_ONLY_PERM = "action:readOnly";
export const READ_ONLY_REFUSAL = "This sign-in can look only, so nothing was changed. Ask the Owner if you need to make a change.";

export function readOnlyUsersOn(s: Record<string, unknown>): boolean {
  return s.readOnlyUsersOn === true || s.readOnlyUsersOn === "true";
}

/** The refusal for this button press, or null to let it run. perms null = the Owner (everything). */
export function readOnlyRefusal(on: boolean, perms: Set<string> | null, buttonPress: boolean): string | null {
  if (!on || !buttonPress || perms === null) return null;
  return perms.has(READ_ONLY_PERM) ? READ_ONLY_REFUSAL : null;
}

export class ReadOnlyError extends Error {}
