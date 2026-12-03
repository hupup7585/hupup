/**
 * Deep check A-07 (Abraham, Dec 2, 2026, 8:40 PM ET): "Keep this device signed in" per role. The three switches
 * (Owner, Secretary, delivery drivers) stay as they are; a role the Owner made in Staff > Roles can have its own
 * choice. The setting keepSignedInRoles holds "roleId:yes" / "roleId:no" pairs, comma separated. Empty (the default)
 * = every custom role follows its base switch, as today.
 */
export type KeepChoice = "yes" | "no";

export function parseRoleKeep(v: unknown): Record<number, KeepChoice> {
  const out: Record<number, KeepChoice> = {};
  for (const part of String(v ?? "").split(",")) {
    const m = part.trim().match(/^(\d+):(yes|no)$/);
    if (m) out[Number(m[1])] = m[2] as KeepChoice;
  }
  return out;
}

export function formatRoleKeep(map: Record<number, KeepChoice>): string {
  return Object.entries(map)
    .filter(([, c]) => c === "yes" || c === "no")
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([id, c]) => `${id}:${c}`)
    .join(",");
}

type KeepSettings = { keepSignedInOwner?: unknown; keepSignedInOffice?: unknown; keepSignedInDriver?: unknown; keepSignedInRoles?: unknown };

/** May this person keep a device signed in? The Owner always follows the Owner switch. */
export function keepAllowed(st: KeepSettings, role: string, roleId?: number | null): boolean {
  if (role === "owner") return Boolean(st.keepSignedInOwner);
  if (roleId != null) {
    const own = parseRoleKeep(st.keepSignedInRoles)[roleId];
    if (own) return own === "yes";
  }
  return Boolean(role === "secretary" ? st.keepSignedInOffice : st.keepSignedInDriver);
}
