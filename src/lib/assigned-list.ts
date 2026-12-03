import { toE164, usPhone } from "@/lib/phone";

/* New plan F9 (RS #2): the Owner's list of who looks after which customer (no database, safe for the settings list). */

/** The Owner's list, one line each: "customer phone | staff phone". */
export function byHand(st: Record<string, unknown>, from: string): string | null {
  for (const line of String(st.assignedStaffList ?? "").split("\n")) {
    const [c, s] = line.split("|").map((x) => x.trim());
    if (c && s && usPhone(c) === from) return toE164(s);
  }
  return null;
}

export const checkAssignedList = (v: string) =>
  v.split("\n").filter((l) => l.trim()).every((l) => {
    const [c, s] = l.split("|").map((x) => x.trim());
    return Boolean(usPhone(c ?? "") && usPhone(s ?? ""));
  })
    ? null
    : 'One line each: the customer\'s phone, then "|", then the staff phone, like (845) 555-0101 | (845) 555-0102.';
