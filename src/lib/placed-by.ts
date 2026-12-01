import { OWNER_FULL_NAME } from "@/lib/config";
import { formatPhone } from "@/lib/phone";

/**
 * Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): every order page shows who placed the order, exactly one of
 * "Website", "Phone Line" (with the caller's number) or "Staff in Admin: [name] ([Owner / Secretary / Delivery])".
 * Orders made before this was saved, whose maker can't be found in the records, say "Not recorded (before Nov 30, 2026)".
 * Saved when the order is made; staff cannot change it.
 */
export const NOT_RECORDED = "Not recorded (before Nov 30, 2026)";
const ROLE_NAME: Record<string, string> = { owner: "Owner", secretary: "Secretary", delivery: "Delivery" };

export type PlacedByOrder = { channel: string; createdByRole: string | null; createdByName: string | null; createdByStaffId: number | null };

/** The staff member's name (Owner's own sign-in has no staff row: the Owner's name). */
export function staffName(o: Pick<PlacedByOrder, "createdByRole" | "createdByName">): string | null {
  if (!o.createdByRole) return null;
  return o.createdByName?.trim() || (o.createdByRole === "owner" ? OWNER_FULL_NAME : null) || ROLE_NAME[o.createdByRole] || "Staff";
}

/** The one "Placed By" line. callerPhone: the number that called the hotline (phone orders). */
export function placedBy(o: PlacedByOrder, callerPhone?: string | null): string {
  if (o.channel === "WEB") return "Website";
  if (o.channel === "PHONE") return callerPhone ? `Phone Line, ${formatPhone(callerPhone)}` : "Phone Line";
  const name = staffName(o);
  if (!name) return NOT_RECORDED;
  return `Staff in Admin: ${name} (${ROLE_NAME[o.createdByRole!] ?? o.createdByRole})`;
}

/** The Orders list filter (rule 4): "web", "phone", "staff:<id>" or "owner" (the Owner's own sign-in), "none". */
export function placedByKey(o: PlacedByOrder): string {
  if (o.channel === "WEB") return "web";
  if (o.channel === "PHONE") return "phone";
  if (!o.createdByRole) return "none";
  return o.createdByStaffId ? `staff:${o.createdByStaffId}` : "owner";
}
