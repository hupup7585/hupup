import { db, schema } from "@/lib/db";

/**
 * Decided item A21 (Dec 1, 2026): the 24 halls are Directory entries, the hall name in the last-name column (the
 * decision). The listed alternative, a separate Halls list (hallsListOn, Off), shows them on their own on the
 * Directory page. The same rule as the phone's hall lookup (PH-28): the entry numbers in lookupHallIds, or else every
 * entry with no first name and no phone number. Read only: halls are still added and changed in the Directory list.
 */
export const hallsListOn = (st: Record<string, unknown>) => st.hallsListOn === true;
export function hallIds(st: Record<string, unknown>): number[] {
  return String(st.lookupHallIds ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number);
}
export async function directoryHalls(st: Record<string, unknown>) {
  const ids = hallIds(st);
  const rows = await db.select().from(schema.directoryEntries);
  const halls = ids.length ? rows.filter((r) => ids.includes(r.id)) : rows.filter((r) => !r.firstName.trim() && !r.phone);
  return halls.sort((a, b) => a.lastName.localeCompare(b.lastName) || a.id - b.id);
}
